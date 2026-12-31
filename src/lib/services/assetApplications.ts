import { db } from "@/lib/db";
import { monthsBetween } from "@/lib/dates";
import { totalSavings } from "./members";
import { logAudit } from "./auditLog";
import { getCachedAssetPurchaseSettings } from "./settings";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AssetApplicationStatus } from "@prisma/client";

function requirePerm(ctx: Ctx, perm: "assetAcquisition.view" | "assetAcquisition.manage" | "self.request" | "approvals.manage") {
  if (!can(ctx.role, perm)) throw new ForbiddenError(perm);
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

export interface AssetPurchaseEligibility {
  totalSavings: number;
  monthsAsMember: number;
  minMembershipMonths: number;
  minSavingsBalance: number;
  meetsMembershipTenure: boolean;
  meetsSavingsMinimum: boolean;
  hasDefaultedLoan: boolean;
  eligible: boolean;
}

/**
 * A member may apply for an asset once they've been a member for the configured minimum tenure,
 * hold at least the configured minimum savings balance, and (unless the knob is off) have no
 * loan currently in DEFAULTED status. Unlike loans/sales, there's no "exception with a reason"
 * escape hatch here — a high-value, long-term commitment like this has no auto-approve path, so
 * every application is reviewed by staff regardless, and ineligibility is simply shown up front
 * rather than silently bypassable.
 */
export async function checkAssetPurchaseEligibility(memberId: string, ctx?: Ctx): Promise<AssetPurchaseEligibility> {
  const [savings, settings, member] = await Promise.all([
    totalSavings(memberId),
    getCachedAssetPurchaseSettings(ctx),
    db.member.findUniqueOrThrow({ where: { id: memberId } }),
  ]);
  const monthsAsMember = monthsBetween(member.dateJoined, new Date());
  const meetsMembershipTenure = monthsAsMember >= settings.minMembershipMonths;
  const meetsSavingsMinimum = savings >= settings.minSavingsBalance;
  const hasDefaultedLoan = settings.blockIfLoanDefaulted
    ? (await db.loan.count({ where: { memberId, status: "DEFAULTED" } })) > 0
    : false;
  return {
    totalSavings: savings,
    monthsAsMember,
    minMembershipMonths: settings.minMembershipMonths,
    minSavingsBalance: settings.minSavingsBalance,
    meetsMembershipTenure,
    meetsSavingsMinimum,
    hasDefaultedLoan,
    eligible: meetsMembershipTenure && meetsSavingsMinimum && !hasDefaultedLoan,
  };
}

export interface AssetApplicationInput {
  assetId: string;
  memberId: string;
  unitsRequested?: number;
  proposedDepositAmount?: number | null;
  applicantNote?: string | null;
}

async function validateApplicationInput(input: AssetApplicationInput, ctx: Ctx) {
  const unitsRequested = input.unitsRequested ?? 1;
  if (!Number.isInteger(unitsRequested) || unitsRequested < 1) throw new Error("Units requested must be a whole number of at least 1.");
  if (input.proposedDepositAmount != null && input.proposedDepositAmount < 0) throw new Error("Proposed deposit cannot be negative.");

  const asset = await db.assetAcquisition.findUnique({ where: { id: input.assetId, ...orgScope(ctx) }, include: { units: true } });
  if (!asset) throw new Error("Asset acquisition not found.");
  if (asset.status !== "APPROVED") throw new Error("This asset isn't approved for member applications yet.");
  const availableUnits = asset.units.filter((u) => u.status === "AVAILABLE").length;
  if (unitsRequested > availableUnits) {
    throw new Error(`Only ${availableUnits} unit(s) of this asset are currently available (requested ${unitsRequested}).`);
  }

  const eligibility = await checkAssetPurchaseEligibility(input.memberId, ctx);
  if (!eligibility.eligible) {
    const reasons: string[] = [];
    if (!eligibility.meetsMembershipTenure) {
      reasons.push(`has been a member for ${eligibility.monthsAsMember} month(s), short of the required ${eligibility.minMembershipMonths}`);
    }
    if (!eligibility.meetsSavingsMinimum) {
      reasons.push(`savings balance (₦${eligibility.totalSavings.toLocaleString()}) is below the required minimum (₦${eligibility.minSavingsBalance.toLocaleString()})`);
    }
    if (eligibility.hasDefaultedLoan) reasons.push("has a loan currently in default");
    throw new Error(`Member is not eligible to apply for an asset purchase: ${reasons.join("; ")}.`);
  }

  const duplicate = await db.assetApplication.findFirst({
    where: { assetId: input.assetId, memberId: input.memberId, status: { in: ["SUBMITTED", "UNDER_REVIEW", "APPROVED", "WAITLISTED"] }, ...orgScope(ctx) },
  });
  if (duplicate) throw new Error("This member already has an active application for this asset.");

  return { unitsRequested };
}

/** Staff-created application on a member's behalf — mirrors sales.ts's createSale. */
export async function createAssetApplication(ctx: Ctx, input: AssetApplicationInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  const { unitsRequested } = await validateApplicationInput(input, ctx);
  const application = await db.assetApplication.create({
    data: {
      assetId: input.assetId,
      memberId: input.memberId,
      unitsRequested,
      proposedDepositAmount: input.proposedDepositAmount ?? null,
      applicantNote: input.applicantNote?.trim() || null,
      requestedById: ctx.userId,
      ...orgScope(ctx),
    },
  });
  await logAudit(ctx, { action: "ASSET_APPLICATION_CREATED", entityType: "AssetApplication", entityId: application.id, after: application });
  return application;
}

/** Member self-service application — mirrors sales.ts's requestSale. */
export async function requestAssetApplication(ctx: Ctx, input: Omit<AssetApplicationInput, "memberId">) {
  requirePerm(ctx, "self.request");
  if (!ctx.memberId) throw new Error("Your account isn't linked to a membership record yet.");
  const full: AssetApplicationInput = { ...input, memberId: ctx.memberId };
  const { unitsRequested } = await validateApplicationInput(full, ctx);
  const application = await db.assetApplication.create({
    data: {
      assetId: full.assetId,
      memberId: full.memberId,
      unitsRequested,
      proposedDepositAmount: full.proposedDepositAmount ?? null,
      applicantNote: full.applicantNote?.trim() || null,
      requestedById: ctx.userId,
      ...orgScope(ctx),
    },
  });
  await logAudit(ctx, { action: "ASSET_APPLICATION_REQUESTED_BY_MEMBER", entityType: "AssetApplication", entityId: application.id, after: application });
  return application;
}

/** Mirrors assetAcquisitions.ts's assertCanReview: approvals.manage + assetAcquisition.manage,
 * plus separation of duties. */
async function assertCanReview(ctx: Ctx, requestedById: string | null) {
  requirePerm(ctx, "approvals.manage");
  requirePerm(ctx, "assetAcquisition.manage");
  if (requestedById === ctx.userId) {
    throw new Error("You can't approve or reject your own asset application — ask another Admin or Treasurer.");
  }
}

export async function listPendingApplications(ctx: Ctx) {
  requirePerm(ctx, "approvals.manage");
  return db.assetApplication.findMany({
    where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] }, ...orgScope(ctx) },
    include: { asset: true, member: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function markUnderReview(ctx: Ctx, id: string) {
  requirePerm(ctx, "approvals.manage");
  const existing = await db.assetApplication.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "SUBMITTED") throw new Error("Only a submitted application can be marked under review.");
  const updated = await db.assetApplication.update({ where: { id, ...orgScope(ctx) }, data: { status: "UNDER_REVIEW" } });
  await logAudit(ctx, { action: "ASSET_APPLICATION_UNDER_REVIEW", entityType: "AssetApplication", entityId: id, before: existing, after: updated });
  return updated;
}

export async function approveApplication(ctx: Ctx, id: string) {
  const existing = await db.assetApplication.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "SUBMITTED" && existing.status !== "UNDER_REVIEW") throw new Error("Only a submitted or under-review application can be approved.");
  await assertCanReview(ctx, existing.requestedById);
  const updated = await db.assetApplication.update({
    where: { id, ...orgScope(ctx) },
    data: { status: "APPROVED", reviewedById: ctx.userId, reviewedByName: ctx.name, reviewedAt: new Date() },
  });
  await logAudit(ctx, { action: "ASSET_APPLICATION_APPROVED", entityType: "AssetApplication", entityId: id, before: existing, after: updated });
  return updated;
}

export async function rejectApplication(ctx: Ctx, id: string, reason: string) {
  const existing = await db.assetApplication.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "SUBMITTED" && existing.status !== "UNDER_REVIEW") throw new Error("Only a submitted or under-review application can be rejected.");
  await assertCanReview(ctx, existing.requestedById);
  if (!reason.trim()) throw new Error("A rejection reason is required.");
  const updated = await db.assetApplication.update({
    where: { id, ...orgScope(ctx) },
    data: { status: "REJECTED", reviewedById: ctx.userId, reviewedByName: ctx.name, reviewedAt: new Date(), rejectionReason: reason.trim() },
  });
  await logAudit(ctx, { action: "ASSET_APPLICATION_REJECTED", entityType: "AssetApplication", entityId: id, before: existing, after: updated });
  return updated;
}

/** Waitlisted when the member is eligible and approved in principle but no unit is available yet
 * — allocateAsset() can still be called against a WAITLISTED application once units free up. */
export async function waitlistApplication(ctx: Ctx, id: string, note?: string | null) {
  const existing = await db.assetApplication.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "SUBMITTED" && existing.status !== "UNDER_REVIEW") throw new Error("Only a submitted or under-review application can be waitlisted.");
  await assertCanReview(ctx, existing.requestedById);
  const updated = await db.assetApplication.update({
    where: { id, ...orgScope(ctx) },
    data: { status: "WAITLISTED", reviewedById: ctx.userId, reviewedByName: ctx.name, reviewedAt: new Date(), waitlistNote: note?.trim() || null },
  });
  await logAudit(ctx, { action: "ASSET_APPLICATION_WAITLISTED", entityType: "AssetApplication", entityId: id, before: existing, after: updated });
  return updated;
}

/** The applicant themself (self.request, while still unreviewed-or-waitlisted) or staff
 * (assetAcquisition.manage) can withdraw an application any time before it's allocated. */
export async function cancelApplication(ctx: Ctx, id: string) {
  const existing = await db.assetApplication.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (!["SUBMITTED", "UNDER_REVIEW", "APPROVED", "WAITLISTED"].includes(existing.status)) {
    throw new Error("This application can no longer be cancelled.");
  }
  const isOwnRequest = existing.requestedById === ctx.userId && can(ctx.role, "self.request");
  const isStaff = can(ctx.role, "assetAcquisition.manage");
  if (!isOwnRequest && !isStaff) throw new ForbiddenError("assetAcquisition.manage");
  const updated = await db.assetApplication.update({ where: { id, ...orgScope(ctx) }, data: { status: "CANCELLED" } });
  await logAudit(ctx, { action: "ASSET_APPLICATION_CANCELLED", entityType: "AssetApplication", entityId: id, before: existing, after: updated });
  return updated;
}

export async function listApplications(ctx: Ctx, opts: { assetId?: string; memberId?: string; status?: string } = {}) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetApplication.findMany({
    where: { assetId: opts.assetId, memberId: opts.memberId, status: opts.status ? (opts.status as AssetApplicationStatus) : undefined, ...orgScope(ctx) },
    include: { asset: true, member: true },
    orderBy: { createdAt: "desc" },
  });
}

export async function getApplication(ctx: Ctx, id: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetApplication.findUniqueOrThrow({
    where: { id, ...orgScope(ctx) },
    include: { asset: { include: { units: true } }, member: true, allocations: { include: { unit: true, owners: { include: { member: true } } } } },
  });
}

export async function listMyApplications(ctx: Ctx) {
  requirePerm(ctx, "self.request");
  if (!ctx.memberId) return [];
  return db.assetApplication.findMany({ where: { memberId: ctx.memberId, ...orgScope(ctx) }, include: { asset: true }, orderBy: { createdAt: "desc" } });
}

/**
 * A deliberately narrower view than assetAcquisitions.ts's listAssets (which needs
 * assetAcquisition.view — staff-only): members only ever see APPROVED assets with at least one
 * AVAILABLE unit, and never the acquisition cost, funding source or ledger details, which stay
 * staff-only financial information.
 */
export async function listAvailableAssetsForMembers(ctx: Ctx) {
  requirePerm(ctx, "self.request");
  const assets = await db.assetAcquisition.findMany({
    where: { status: "APPROVED", units: { some: { status: "AVAILABLE" } }, ...orgScope(ctx) },
    include: { units: true },
    orderBy: { createdAt: "desc" },
  });
  return assets.map((a) => ({
    id: a.id,
    title: a.title,
    category: a.category,
    location: a.location,
    specification: a.specification,
    description: a.description,
    sellingPrice: a.sellingPrice,
    availableUnits: a.units.filter((u) => u.status === "AVAILABLE").length,
  }));
}
