import { db } from "@/lib/db";
import { num } from "@/lib/money";
import { logAudit } from "./auditLog";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AssetOwnershipStage, Prisma } from "@prisma/client";

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "assetAcquisition.view")) throw new ForbiddenError("assetAcquisition.view");
}
function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "assetAcquisition.manage")) throw new ForbiddenError("assetAcquisition.manage");
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

const AUTO_STAGES: AssetOwnershipStage[] = ["ALLOCATED", "DEPOSIT_PAID", "INSTALMENT_IN_PROGRESS", "FULLY_PAID"];

/** Called once, right after an AssetAllocation is created — see allocateAsset() in
 * assetAllocations.ts. Takes a plain organizationId (not a Ctx) since every caller only has a
 * `tx`, matching the allocation's own already-stamped value rather than re-deriving it. */
export async function createOwnershipRecord(tx: Prisma.TransactionClient, allocationId: string, organizationId?: string | null) {
  return tx.assetOwnershipRecord.create({ data: { allocationId, stage: "ALLOCATED", ...(organizationId ? { organizationId } : {}) } });
}

/**
 * Re-derives the auto portion of the ownership stage (ALLOCATED/DEPOSIT_PAID/
 * INSTALMENT_IN_PROGRESS/FULLY_PAID) from the allocation's own current payment state, and always
 * moves a cancelled allocation to CLOSED — there's no ownership left to track once a sale is
 * cancelled. Never touches a record that has already moved into the manual, staff-driven stages
 * (OWNERSHIP_PENDING_DOCUMENTATION onward): those only ever advance through transferOwnership/
 * closeOwnershipRecord below, independent of payment status. Call this inside the same
 * transaction as whatever just changed the allocation's payment state or status.
 */
export async function syncOwnershipStage(tx: Prisma.TransactionClient, allocationId: string) {
  const record = await tx.assetOwnershipRecord.findUnique({ where: { allocationId } });
  if (!record) return;

  const allocation = await tx.assetAllocation.findUniqueOrThrow({ where: { id: allocationId } });

  let target: AssetOwnershipStage = record.stage;
  if (allocation.status === "CANCELLED") {
    target = "CLOSED";
  } else if (AUTO_STAGES.includes(record.stage)) {
    if (allocation.status === "COMPLETED") {
      target = "FULLY_PAID";
    } else if (allocation.numberOfInstalments != null) {
      const instalments = await tx.assetInstalment.findMany({ where: { allocationId } });
      const hasInstalmentPayment = instalments.some((i) => i.kind === "INSTALMENT" && num(i.amountPaid) > 0);
      const depositRow = instalments.find((i) => i.kind === "DEPOSIT");
      if (hasInstalmentPayment) target = "INSTALMENT_IN_PROGRESS";
      else if (depositRow && depositRow.status === "PAID") target = "DEPOSIT_PAID";
      else target = "ALLOCATED";
    } else {
      target = "ALLOCATED";
    }
  }

  if (target !== record.stage) {
    await tx.assetOwnershipRecord.update({ where: { allocationId }, data: { stage: target, stageUpdatedAt: new Date() } });
  }
}

/** Lazily backfills an ownership record (and re-syncs it) for any allocation created before this
 * phase shipped, mirroring the codebase's own ensureDefaults() "create once, on first use"
 * convention — no data migration needed. */
export async function getOwnershipRecord(ctx: Ctx, allocationId: string) {
  requireView(ctx);
  const existing = await db.assetOwnershipRecord.findUnique({ where: { allocationId, ...orgScope(ctx) } });
  if (existing) return existing;
  try {
    return await db.$transaction(async (tx) => {
      await createOwnershipRecord(tx, allocationId, ctx.organizationId);
      await syncOwnershipStage(tx, allocationId);
      return tx.assetOwnershipRecord.findUniqueOrThrow({ where: { allocationId, ...orgScope(ctx) } });
    });
  } catch {
    // Two requests can both pass the findUnique check above for the same never-before-viewed
    // allocation; the loser's create hits AssetOwnershipRecord's unique allocationId constraint
    // instead of failing cleanly. Rather than surface that raw error, fall back to the record the
    // winner just created.
    return db.assetOwnershipRecord.findUniqueOrThrow({ where: { allocationId, ...orgScope(ctx) } });
  }
}

/** Staff begin gathering legal paperwork for a unit that's been paid off in full — refused if the
 * allocation hasn't actually reached FULLY_PAID, so staff can never jump ahead of real payment
 * status. */
export async function startOwnershipDocumentation(ctx: Ctx, allocationId: string) {
  requireManage(ctx);
  const record = await db.assetOwnershipRecord.findUniqueOrThrow({ where: { allocationId, ...orgScope(ctx) } });
  if (record.stage !== "FULLY_PAID") throw new Error("Ownership documentation can only start once the allocation is fully paid.");

  const updated = await db.assetOwnershipRecord.update({
    where: { allocationId, ...orgScope(ctx) },
    data: { stage: "OWNERSHIP_PENDING_DOCUMENTATION", stageUpdatedAt: new Date() },
  });
  await logAudit(ctx, {
    action: "ASSET_OWNERSHIP_DOCUMENTATION_STARTED",
    entityType: "AssetOwnershipRecord",
    entityId: record.id,
    before: { stage: record.stage },
    after: { stage: updated.stage },
  });
  return updated;
}

/**
 * The only way ownership actually transfers — always explicit, always gated by approvals.manage
 * (being fully paid only unlocks startOwnershipDocumentation above, never this), and only once at
 * least one Ownership Transfer document is on file against this record.
 */
export async function transferOwnership(ctx: Ctx, allocationId: string, note?: string | null) {
  if (!can(ctx.role, "approvals.manage")) throw new ForbiddenError("approvals.manage");
  const record = await db.assetOwnershipRecord.findUniqueOrThrow({ where: { allocationId, ...orgScope(ctx) } });
  if (record.stage !== "OWNERSHIP_PENDING_DOCUMENTATION") {
    throw new Error("Ownership can only be transferred once documentation has started and is in progress.");
  }
  const hasTransferDoc = await db.assetDocument.findFirst({
    where: { entityType: "OWNERSHIP_RECORD", entityId: record.id, documentType: "OWNERSHIP_TRANSFER", ...orgScope(ctx) },
  });
  if (!hasTransferDoc) throw new Error("Attach at least one Ownership Transfer document before transferring ownership.");

  const updated = await db.assetOwnershipRecord.update({
    where: { allocationId, ...orgScope(ctx) },
    data: {
      stage: "OWNERSHIP_TRANSFERRED",
      stageUpdatedAt: new Date(),
      transferredById: ctx.userId,
      transferredAt: new Date(),
      transferNote: note?.trim() || null,
    },
  });
  await logAudit(ctx, {
    action: "ASSET_OWNERSHIP_TRANSFERRED",
    entityType: "AssetOwnershipRecord",
    entityId: record.id,
    before: { stage: record.stage },
    after: { stage: updated.stage, transferredById: ctx.userId },
  });
  return updated;
}

/** Administrative file-closing once transfer is on record — no further ownership action is
 * expected after this. */
export async function closeOwnershipRecord(ctx: Ctx, allocationId: string, note?: string | null) {
  requireManage(ctx);
  const record = await db.assetOwnershipRecord.findUniqueOrThrow({ where: { allocationId, ...orgScope(ctx) } });
  if (record.stage !== "OWNERSHIP_TRANSFERRED") throw new Error("Only a record whose ownership has already transferred can be closed.");

  const updated = await db.assetOwnershipRecord.update({
    where: { allocationId, ...orgScope(ctx) },
    data: { stage: "CLOSED", stageUpdatedAt: new Date(), closedById: ctx.userId, closedAt: new Date(), closeNote: note?.trim() || null },
  });
  await logAudit(ctx, {
    action: "ASSET_OWNERSHIP_RECORD_CLOSED",
    entityType: "AssetOwnershipRecord",
    entityId: record.id,
    before: { stage: record.stage },
    after: { stage: updated.stage },
  });
  return updated;
}
