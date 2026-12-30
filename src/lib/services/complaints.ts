import { db } from "@/lib/db";
import { logAudit } from "./auditLog";
import { notifyMember } from "./notifications";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "complaint.view")) throw new ForbiddenError("complaint.view");
}
function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "complaint.manage")) throw new ForbiddenError("complaint.manage");
}
function requireRequest(ctx: Ctx) {
  if (!can(ctx.role, "self.request")) throw new ForbiddenError("self.request");
}

/** Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection (lib/db.ts). */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

const COMPLAINT_INCLUDE = { notes: { orderBy: { createdAt: "asc" as const } }, member: true };

/** Only Admin may act on an escalated complaint — Treasurer keeps read access but the handoff
 * means further action is Admin's call, mirroring how escalation works in a real complaints desk. */
function assertCanAct(ctx: Ctx, status: string) {
  if (status === "ESCALATED" && ctx.role !== "ADMIN") {
    throw new Error("This complaint has been escalated to an Admin — only an Admin can act on it now.");
  }
  if (status === "RESOLVED") {
    throw new Error("This complaint is already resolved.");
  }
}

export async function fileComplaint(ctx: Ctx, input: { subject: string; description: string }) {
  requireRequest(ctx);
  if (!ctx.memberId) throw new Error("Your account isn't linked to a membership record yet.");
  const subject = input.subject.trim();
  const description = input.description.trim();
  if (!subject) throw new Error("Enter a subject for your complaint.");
  if (subject.length > 120) throw new Error("Subject must be 120 characters or fewer.");
  if (!description) throw new Error("Describe your complaint.");
  if (description.length > 4000) throw new Error("Description must be 4000 characters or fewer.");

  const complaint = await db.complaint.create({
    data: { memberId: ctx.memberId, subject, description, ...orgScope(ctx) },
  });
  await logAudit(ctx, { action: "COMPLAINT_FILED", entityType: "Complaint", entityId: complaint.id, after: complaint });
  return complaint;
}

export async function listMyComplaints(ctx: Ctx) {
  requireRequest(ctx);
  if (!ctx.memberId) return [];
  return db.complaint.findMany({ where: { memberId: ctx.memberId, ...orgScope(ctx) }, include: COMPLAINT_INCLUDE, orderBy: { createdAt: "desc" } });
}

export async function listComplaints(ctx: Ctx, opts: { status?: "OPEN" | "ESCALATED" | "RESOLVED" } = {}) {
  requireView(ctx);
  return db.complaint.findMany({
    where: { ...(opts.status ? { status: opts.status } : {}), ...orgScope(ctx) },
    include: COMPLAINT_INCLUDE,
    orderBy: { createdAt: "asc" },
  });
}

export async function getComplaint(ctx: Ctx, id: string) {
  const complaint = await db.complaint.findUniqueOrThrow({ where: { id, ...orgScope(ctx) }, include: COMPLAINT_INCLUDE });
  if (can(ctx.role, "complaint.view")) return complaint;
  if (can(ctx.role, "self.request") && complaint.memberId === ctx.memberId) return complaint;
  throw new ForbiddenError("complaint.view");
}

export async function addNote(ctx: Ctx, complaintId: string, body: string) {
  requireManage(ctx);
  const text = body.trim();
  if (!text) throw new Error("Enter a note.");
  const complaint = await db.complaint.findUniqueOrThrow({ where: { id: complaintId, ...orgScope(ctx) } });
  assertCanAct(ctx, complaint.status);

  const note = await db.complaintNote.create({
    data: { complaintId, authorId: ctx.userId, authorName: ctx.name, body: text, ...orgScope(ctx) },
  });
  await logAudit(ctx, { action: "COMPLAINT_NOTE_ADDED", entityType: "Complaint", entityId: complaintId, after: note });
  await notifyMember(complaint.memberId, {
    category: "COMPLAINT_NOTE_ADDED",
    title: "Update on your complaint",
    body: `${ctx.name} added a note to your complaint "${complaint.subject}".`,
    linkHref: "/me/complaints",
  });
  return note;
}

/** Staff (Treasurer/Admin) hand off, or the complaining member escalates their own, unresolved complaint. */
export async function escalateComplaint(ctx: Ctx, complaintId: string, note: string) {
  const text = note.trim();
  if (!text) throw new Error("Explain why this is being escalated.");
  const complaint = await db.complaint.findUniqueOrThrow({ where: { id: complaintId, ...orgScope(ctx) } });

  const isStaff = can(ctx.role, "complaint.manage");
  const isOwner = can(ctx.role, "self.request") && complaint.memberId === ctx.memberId;
  if (!isStaff && !isOwner) throw new ForbiddenError("complaint.manage");
  if (complaint.status !== "OPEN") throw new Error("Only an open complaint can be escalated.");

  const [updated] = await db.$transaction([
    db.complaint.update({ where: { id: complaintId, ...orgScope(ctx) }, data: { status: "ESCALATED", escalatedAt: new Date(), escalatedById: ctx.userId } }),
    db.complaintNote.create({ data: { complaintId, authorId: ctx.userId, authorName: ctx.name, body: text, ...orgScope(ctx) } }),
  ]);
  await logAudit(ctx, { action: "COMPLAINT_ESCALATED", entityType: "Complaint", entityId: complaintId, before: complaint, after: updated });
  if (isStaff) {
    await notifyMember(complaint.memberId, {
      category: "COMPLAINT_ESCALATED",
      title: "Your complaint has been escalated",
      body: `Your complaint "${complaint.subject}" has been escalated to an Admin.`,
      linkHref: "/me/complaints",
    });
  }
  return updated;
}

export async function resolveComplaint(ctx: Ctx, complaintId: string, note: string) {
  requireManage(ctx);
  const text = note.trim();
  if (!text) throw new Error("Explain how this complaint was resolved.");
  const complaint = await db.complaint.findUniqueOrThrow({ where: { id: complaintId, ...orgScope(ctx) } });
  assertCanAct(ctx, complaint.status);

  const [updated] = await db.$transaction([
    db.complaint.update({ where: { id: complaintId, ...orgScope(ctx) }, data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: ctx.userId } }),
    db.complaintNote.create({ data: { complaintId, authorId: ctx.userId, authorName: ctx.name, body: text, ...orgScope(ctx) } }),
  ]);
  await logAudit(ctx, { action: "COMPLAINT_RESOLVED", entityType: "Complaint", entityId: complaintId, before: complaint, after: updated });
  await notifyMember(complaint.memberId, {
    category: "COMPLAINT_RESOLVED",
    title: "Your complaint has been resolved",
    body: `Your complaint "${complaint.subject}" has been marked resolved.`,
    linkHref: "/me/complaints",
  });
  return updated;
}
