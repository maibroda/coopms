import { db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import { createOwnershipRecord, syncOwnershipStage } from "./assetOwnership";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AssetAllocationStatus } from "@prisma/client";

function requirePerm(ctx: Ctx, perm: "assetAcquisition.view" | "assetAcquisition.manage") {
  if (!can(ctx.role, perm)) throw new ForbiddenError(perm);
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

export interface AllocateOwnerInput {
  memberId: string;
  sharePercent: number;
}

export interface AllocateInput {
  applicationId: string;
  unitIds: string[];
  /** Omit for the common single-owner case — defaults to the application's own member at 100%. */
  owners?: AllocateOwnerInput[];
  notes?: string | null;
}

const SHARE_TOLERANCE = 0.01;

/**
 * Turns an APPROVED or WAITLISTED application into one AssetAllocation per requested unit —
 * exactly application.unitsRequested unit ids must be given, each AVAILABLE and belonging to the
 * application's own asset, so a multi-unit purchase is still one atomic allocation. Joint
 * ownership (owners[]) applies identically to every unit being allocated in this call.
 */
export async function allocateAsset(ctx: Ctx, input: AllocateInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  const application = await db.assetApplication.findUniqueOrThrow({ where: { id: input.applicationId, ...orgScope(ctx) } });
  if (application.status !== "APPROVED" && application.status !== "WAITLISTED") {
    throw new Error("Only an approved or waitlisted application can be allocated.");
  }
  if (input.unitIds.length !== application.unitsRequested) {
    throw new Error(`This application requested ${application.unitsRequested} unit(s) — select exactly that many to allocate.`);
  }

  const owners = input.owners?.length
    ? input.owners
    : [{ memberId: application.memberId, sharePercent: 100 }];
  const shareSum = owners.reduce((s, o) => s + o.sharePercent, 0);
  if (Math.abs(shareSum - 100) > SHARE_TOLERANCE) throw new Error(`Ownership shares must sum to 100% (currently ${shareSum}%).`);
  if (!owners.some((o) => o.memberId === application.memberId)) {
    throw new Error("The applicant must be included among the owners.");
  }

  const units = await db.assetUnit.findMany({ where: { id: { in: input.unitIds }, ...orgScope(ctx) } });
  if (units.length !== input.unitIds.length) throw new Error("One or more selected units could not be found.");
  for (const unit of units) {
    if (unit.assetId !== application.assetId) throw new Error("A selected unit does not belong to this application's asset.");
    if (unit.status !== "AVAILABLE") throw new Error(`Unit ${unit.unitLabel} is not available for allocation.`);
  }

  const asset = await db.assetAcquisition.findUniqueOrThrow({ where: { id: application.assetId, ...orgScope(ctx) } });

  return db.$transaction(async (tx) => {
    const allocations = [];
    for (const unit of units) {
      const sellingPrice = unit.sellingPriceOverride ? num(unit.sellingPriceOverride) : num(asset.sellingPrice);
      const allocation = await tx.assetAllocation.create({
        data: {
          applicationId: application.id,
          unitId: unit.id,
          sellingPrice: round2(sellingPrice),
          allocatedById: ctx.userId,
          notes: input.notes?.trim() || null,
          ...orgScope(ctx),
          owners: {
            create: owners.map((o) => ({
              memberId: o.memberId,
              sharePercent: round2(o.sharePercent),
              isPrimary: o.memberId === application.memberId,
              ...orgScope(ctx),
            })),
          },
        },
        include: { owners: true },
      });
      await tx.assetUnit.update({ where: { id: unit.id, ...orgScope(ctx) }, data: { status: "ALLOCATED" } });
      await createOwnershipRecord(tx, allocation.id, ctx.organizationId);
      allocations.push(allocation);
    }
    const updatedApplication = await tx.assetApplication.update({ where: { id: application.id, ...orgScope(ctx) }, data: { status: "ALLOCATED" } });
    await logAudit(ctx, {
      action: "ASSET_ALLOCATED",
      entityType: "AssetApplication",
      entityId: application.id,
      before: application,
      after: { application: updatedApplication, allocations },
    });
    return allocations;
  });
}

/**
 * Operational "undo a mistaken allocation" path only — frees the unit back to AVAILABLE and
 * reopens the application for re-allocation. Refused once an instalment plan has been generated
 * (not just once a payment has been made): schedule generation already posts a journal entry
 * recognizing margin/interest/admin-charge income, so unwinding it needs the proper reversal —
 * proposeAssetCancellation/approveAssetCancellation in assetCancellations.ts (Phase 4) — not this
 * simple status flip.
 */
export async function cancelAllocation(ctx: Ctx, id: string, reason: string) {
  requirePerm(ctx, "assetAcquisition.manage");
  if (!reason.trim()) throw new Error("A cancellation reason is required.");
  const existing = await db.assetAllocation.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "ACTIVE") throw new Error("Only an active allocation can be cancelled.");
  if (existing.numberOfInstalments != null) {
    throw new Error("A payment plan has already been generated for this allocation — propose a cancellation instead so the schedule's ledger entry is properly reversed.");
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.assetAllocation.update({
      where: { id, ...orgScope(ctx) },
      data: { status: "CANCELLED", cancelledById: ctx.userId, cancelledAt: new Date(), cancellationReason: reason.trim() },
    });
    await tx.assetUnit.update({ where: { id: existing.unitId, ...orgScope(ctx) }, data: { status: "AVAILABLE" } });
    const application = await tx.assetApplication.findUniqueOrThrow({ where: { id: existing.applicationId, ...orgScope(ctx) } });
    if (application.status === "ALLOCATED") {
      await tx.assetApplication.update({ where: { id: application.id, ...orgScope(ctx) }, data: { status: "APPROVED" } });
    }
    await syncOwnershipStage(tx, id);
    await logAudit(ctx, { action: "ASSET_ALLOCATION_CANCELLED", entityType: "AssetAllocation", entityId: id, before: existing, after: updated });
    return updated;
  });
}

export async function listAllocations(ctx: Ctx, opts: { assetId?: string; status?: string } = {}) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetAllocation.findMany({
    where: {
      status: opts.status ? (opts.status as AssetAllocationStatus) : undefined,
      unit: opts.assetId ? { assetId: opts.assetId } : undefined,
      ...orgScope(ctx),
    },
    include: { unit: { include: { asset: true } }, owners: { include: { member: true } }, application: { include: { member: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export async function getAllocation(ctx: Ctx, id: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetAllocation.findUniqueOrThrow({
    where: { id, ...orgScope(ctx) },
    include: {
      unit: { include: { asset: true } },
      owners: { include: { member: true } },
      application: { include: { member: true } },
      instalments: { orderBy: { periodIndex: "asc" } },
      payments: { include: { destinationAccount: true }, orderBy: { paidOn: "desc" } },
    },
  });
}
