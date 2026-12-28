import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { fileComplaint, listMyComplaints, listComplaints, getComplaint, addNote, escalateComplaint, resolveComplaint } from "@/lib/services/complaints";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Complaints & Escalation (Module 6)", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberACtx: Ctx;
  let memberBCtx: Ctx;

  beforeAll(async () => {
    await db.$transaction([
      db.complaintNote.deleteMany(),
      db.complaint.deleteMany(),
      db.notificationEvent.deleteMany(),
      db.auditLog.deleteMany(),
      db.user.deleteMany({ where: { email: { contains: "complaints-" } } }),
      db.member.deleteMany({ where: { membershipNumber: { startsWith: "CMPL" } } }),
    ]);

    const admin = await createUser({ email: "complaints-admin@test.local", password: "Password123!", name: "Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "complaints-treasurer@test.local", password: "Password123!", name: "Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    const memberA = await createMember(adminCtx, {
      membershipNumber: "CMPL-A",
      firstName: "Complaint",
      lastName: "A",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
    });
    const userA = await createUser({ email: "complaints-member-a@test.local", password: "Password123!", name: memberA.fullName, role: "MEMBER", memberId: memberA.id });
    memberACtx = { userId: userA.id, role: "MEMBER", name: userA.name, email: userA.email, memberId: memberA.id };

    const memberB = await createMember(adminCtx, {
      membershipNumber: "CMPL-B",
      firstName: "Complaint",
      lastName: "B",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
    });
    const userB = await createUser({ email: "complaints-member-b@test.local", password: "Password123!", name: memberB.fullName, role: "MEMBER", memberId: memberB.id });
    memberBCtx = { userId: userB.id, role: "MEMBER", name: userB.name, email: userB.email, memberId: memberB.id };
  });

  afterAll(async () => {
    await db.complaintNote.deleteMany();
    await db.complaint.deleteMany();
    await db.$disconnect();
  });

  it("a member can file a complaint, starting OPEN", async () => {
    const complaint = await fileComplaint(memberACtx, { subject: "Deduction mismatch", description: "My savings deduction looks wrong this month." });
    expect(complaint.status).toBe("OPEN");
    const mine = await listMyComplaints(memberACtx);
    expect(mine.find((c) => c.id === complaint.id)).toBeTruthy();
  });

  it("Treasurer can add a note and resolve an OPEN complaint directly, notifying the member", async () => {
    const complaint = await fileComplaint(memberACtx, { subject: "Loan question", description: "When is my loan disbursed?" });
    await addNote(treasurerCtx, complaint.id, "Checking with the loan desk.");
    const resolved = await resolveComplaint(treasurerCtx, complaint.id, "Disbursed today — confirmed with the loan desk.");
    expect(resolved.status).toBe("RESOLVED");
    expect(resolved.resolvedById).toBe(treasurerCtx.userId);

    const full = await getComplaint(memberACtx, complaint.id);
    expect(full.notes).toHaveLength(2);

    const notifications = await db.notificationEvent.findMany({ where: { userId: memberACtx.userId }, orderBy: { createdAt: "asc" } });
    expect(notifications.some((n) => n.category === "COMPLAINT_NOTE_ADDED")).toBe(true);
    expect(notifications.some((n) => n.category === "COMPLAINT_RESOLVED")).toBe(true);
  });

  it("Treasurer can escalate an OPEN complaint; a member can also escalate their own; an unrelated member cannot", async () => {
    const c1 = await fileComplaint(memberACtx, { subject: "Staff conduct", description: "A staff member was rude at the branch." });
    const escalated = await escalateComplaint(treasurerCtx, c1.id, "This needs Admin attention.");
    expect(escalated.status).toBe("ESCALATED");
    expect(escalated.escalatedById).toBe(treasurerCtx.userId);
    const notifications = await db.notificationEvent.findMany({ where: { userId: memberACtx.userId, category: "COMPLAINT_ESCALATED" } });
    expect(notifications.length).toBeGreaterThan(0);

    const c2 = await fileComplaint(memberACtx, { subject: "Unresolved issue", description: "Still waiting on a response." });
    const selfEscalated = await escalateComplaint(memberACtx, c2.id, "I'd like this escalated.");
    expect(selfEscalated.status).toBe("ESCALATED");
    // member-initiated escalation does not notify the member about their own action
    const selfNotifications = await db.notificationEvent.findMany({
      where: { userId: memberACtx.userId, category: "COMPLAINT_ESCALATED", body: { contains: c2.subject } },
    });
    expect(selfNotifications).toHaveLength(0);

    const c3 = await fileComplaint(memberACtx, { subject: "Member B cannot escalate this", description: "..." });
    await expect(escalateComplaint(memberBCtx, c3.id, "Not mine to escalate")).rejects.toThrow(ForbiddenError);
  });

  it("once ESCALATED, Treasurer is refused further action; Admin can still act and resolve it", async () => {
    const complaint = await fileComplaint(memberACtx, { subject: "Needs Admin", description: "Please escalate." });
    await escalateComplaint(treasurerCtx, complaint.id, "Handing off to Admin.");

    await expect(addNote(treasurerCtx, complaint.id, "Trying to help anyway")).rejects.toThrow(/Admin/i);
    await expect(resolveComplaint(treasurerCtx, complaint.id, "Trying to resolve anyway")).rejects.toThrow(/Admin/i);

    await addNote(adminCtx, complaint.id, "I've reviewed this.");
    const resolved = await resolveComplaint(adminCtx, complaint.id, "Resolved by Admin.");
    expect(resolved.status).toBe("RESOLVED");
  });

  it("a RESOLVED complaint refuses further notes, escalation, or resolution", async () => {
    const complaint = await fileComplaint(memberACtx, { subject: "Done already", description: "..." });
    await resolveComplaint(treasurerCtx, complaint.id, "Resolved.");

    await expect(addNote(treasurerCtx, complaint.id, "too late")).rejects.toThrow(/resolved/i);
    await expect(resolveComplaint(adminCtx, complaint.id, "too late")).rejects.toThrow(/resolved/i);
    await expect(escalateComplaint(adminCtx, complaint.id, "too late")).rejects.toThrow(/open/i);
  });

  it("visibility: the filing member can read their own complaint; a different member is refused; staff can read any", async () => {
    const complaint = await fileComplaint(memberACtx, { subject: "Private matter", description: "..." });
    await expect(getComplaint(memberACtx, complaint.id)).resolves.toBeTruthy();
    await expect(getComplaint(memberBCtx, complaint.id)).rejects.toThrow(ForbiddenError);
    await expect(getComplaint(treasurerCtx, complaint.id)).resolves.toBeTruthy();
    await expect(getComplaint(adminCtx, complaint.id)).resolves.toBeTruthy();
  });

  it("staff list view shows all complaints; a MEMBER cannot call it", async () => {
    const all = await listComplaints(treasurerCtx);
    expect(all.length).toBeGreaterThan(0);
    await expect(listComplaints(memberACtx)).rejects.toThrow(ForbiddenError);
  });
});
