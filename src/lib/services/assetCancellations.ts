import { db, type Db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import { syncOwnershipStage } from "./assetOwnership";
import { getCachedAssetPurchaseSettings } from "./settings";
import {
  postJournalEntry,
  voidJournalEntry,
  ensureAssetAcquisitionAccounts,
  ASSET_INSTALMENT_RECEIVABLE_CODE,
  ASSET_CANCELLATION_FEE_INCOME_CODE,
  type JournalEntryLineInput,
} from "./ledger";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { Prisma } from "@prisma/client";

function requirePropose(ctx: Ctx) {
  if (!can(ctx.role, "assetAcquisition.manage")) throw new ForbiddenError("assetAcquisition.manage");
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

/** Mirrors assetAcquisitions.ts's assertCanReview: approvals.manage plus assetAcquisition.manage
 * plus separation of duties (the approver can't be whoever proposed the cancellation). */
function assertCanReview(ctx: Ctx, requestedById: string) {
  if (!can(ctx.role, "approvals.manage")) throw new ForbiddenError("approvals.manage");
  if (!can(ctx.role, "assetAcquisition.manage")) throw new ForbiddenError("assetAcquisition.manage");
  if (requestedById === ctx.userId) {
    throw new Error("You can't approve or reject your own cancellation proposal — ask another Admin or Treasurer.");
  }
}

async function accountIdByCode(tx: Db | Prisma.TransactionClient, code: string, ctx: Ctx): Promise<string> {
  const account = await tx.account.findFirstOrThrow({ where: { code, ...orgScope(ctx) } });
  return account.id;
}

export async function listPendingAssetCancellations(ctx: Ctx) {
  if (!can(ctx.role, "approvals.manage")) throw new ForbiddenError("approvals.manage");
  return db.assetCancellation.findMany({
    where: { status: "PROPOSED", ...orgScope(ctx) },
    include: { allocation: { include: { unit: { include: { asset: true } }, owners: { include: { member: true } } } } },
    orderBy: { requestedAt: "asc" },
  });
}

export async function getAssetCancellation(ctx: Ctx, id: string) {
  if (!can(ctx.role, "assetAcquisition.view")) throw new ForbiddenError("assetAcquisition.view");
  return db.assetCancellation.findUniqueOrThrow({
    where: { id, ...orgScope(ctx) },
    include: { allocation: { include: { unit: { include: { asset: true } }, owners: { include: { member: true } } } }, refundAccount: true },
  });
}

export async function listAssetCancellationsForAllocation(ctx: Ctx, allocationId: string) {
  if (!can(ctx.role, "assetAcquisition.view")) throw new ForbiddenError("assetAcquisition.view");
  return db.assetCancellation.findMany({ where: { allocationId, ...orgScope(ctx) }, orderBy: { requestedAt: "desc" } });
}

/**
 * Computes and records the proposed figures only — no money moves and nothing on the ledger
 * changes until an approver confirms or adjusts them (see approveAssetCancellation). The default
 * split uses AssetPurchaseSettings.cancellationChargePercent against cash actually collected so
 * far (totalPayable - outstandingBalance), never against the full selling price.
 */
export async function proposeAssetCancellation(ctx: Ctx, allocationId: string, reason: string) {
  requirePropose(ctx);
  if (!reason.trim()) throw new Error("A reason is required to propose a cancellation.");
  const allocation = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) } });
  if (allocation.status !== "ACTIVE") throw new Error("Only an active allocation can have a cancellation proposed.");
  if (allocation.numberOfInstalments == null) {
    throw new Error("This allocation has no payment plan — use the simple cancel action instead.");
  }
  const existingPending = await db.assetCancellation.findFirst({ where: { allocationId, status: "PROPOSED", ...orgScope(ctx) } });
  if (existingPending) throw new Error("A cancellation is already pending approval for this allocation.");

  const settings = await getCachedAssetPurchaseSettings(ctx);
  const totalPaid = round2(num(allocation.totalPayable) - num(allocation.outstandingBalance));
  const proposedForfeitAmount = round2((totalPaid * settings.cancellationChargePercent) / 100);
  const proposedRefundAmount = round2(totalPaid - proposedForfeitAmount);

  const cancellation = await db.assetCancellation.create({
    data: {
      allocationId,
      reason: reason.trim(),
      totalPaidAtProposal: totalPaid,
      outstandingBalanceAtProposal: num(allocation.outstandingBalance),
      proposedForfeitAmount,
      proposedRefundAmount,
      requestedById: ctx.userId,
      ...orgScope(ctx),
    },
  });

  await logAudit(ctx, { action: "ASSET_CANCELLATION_PROPOSED", entityType: "AssetCancellation", entityId: cancellation.id, after: cancellation });
  return cancellation;
}

export async function rejectAssetCancellation(ctx: Ctx, id: string, reason: string) {
  const existing = await db.assetCancellation.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  assertCanReview(ctx, existing.requestedById);
  if (existing.status !== "PROPOSED") throw new Error("Only a pending cancellation proposal can be rejected.");
  if (!reason.trim()) throw new Error("A reason is required to reject this proposal.");

  const updated = await db.assetCancellation.update({
    where: { id, ...orgScope(ctx) },
    data: { status: "REJECTED", decidedById: ctx.userId, decidedAt: new Date(), decisionReason: reason.trim() },
  });
  await logAudit(ctx, { action: "ASSET_CANCELLATION_REJECTED", entityType: "AssetCancellation", entityId: id, before: existing, after: updated });
  return updated;
}

export interface ApproveCancellationInput {
  refundAmount: number;
  forfeitAmount: number;
  /** Required only when refundAmount > 0 — the account the refund is paid out of. */
  refundAccountId?: string;
}

/**
 * Voids the original schedule-generation entry in full (cleanly restoring Property/Gain/Interest/
 * AdminCharge to their pre-sale state, since the ledger treats a voided entry as if it never
 * happened — see voidJournalEntry) and, if any cash was actually collected, posts one further
 * 3-line entry disposing of it: Dr Receivable for the net collected (zeroing the stray credit the
 * void just left behind), split between a refund (cash leaving) and a forfeited cancellation fee
 * (new income) — the approver's own split, not the proposal's, is what gets posted. Never auto-
 * forfeits off a system-computed figure: this is always the explicit refund/forfeitAmount an
 * approver confirmed. Then frees the unit and reopens the application exactly as cancelAllocation
 * does for the simpler pre-schedule case.
 */
export async function approveAssetCancellation(ctx: Ctx, id: string, input: ApproveCancellationInput) {
  const existing = await db.assetCancellation.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  assertCanReview(ctx, existing.requestedById);
  if (existing.status !== "PROPOSED") throw new Error("Only a pending cancellation proposal can be approved.");
  if (input.refundAmount < 0 || input.forfeitAmount < 0) throw new Error("Refund and forfeit amounts cannot be negative.");

  const allocation = await db.assetAllocation.findUniqueOrThrow({ where: { id: existing.allocationId, ...orgScope(ctx) } });
  if (allocation.status !== "ACTIVE") throw new Error("This allocation is no longer active.");
  if (!allocation.scheduleJournalEntryId) throw new Error("This allocation has no schedule entry on file to reverse.");

  const netCollected = round2(num(allocation.totalPayable) - num(allocation.outstandingBalance));
  const split = round2(input.refundAmount + input.forfeitAmount);
  if (split !== netCollected) {
    throw new Error(`Refund + forfeit must add up to the ₦${netCollected.toLocaleString()} actually collected (got ₦${split.toLocaleString()}).`);
  }
  if (input.refundAmount > 0 && !input.refundAccountId) throw new Error("Choose which account the refund is paid from.");

  return db.$transaction(async (tx) => {
    await voidJournalEntry(ctx, allocation.scheduleJournalEntryId!, `Asset allocation ${allocation.id} cancelled — ${existing.reason}`, tx);

    let fixupEntry = null;
    if (netCollected > 0) {
      await ensureAssetAcquisitionAccounts(tx, ctx);
      const receivableId = await accountIdByCode(tx, ASSET_INSTALMENT_RECEIVABLE_CODE, ctx);
      const forfeitIncomeId = await accountIdByCode(tx, ASSET_CANCELLATION_FEE_INCOME_CODE, ctx);
      const lines: JournalEntryLineInput[] = [
        { accountId: receivableId, debit: netCollected, credit: 0 },
        ...(input.refundAmount > 0 ? [{ accountId: input.refundAccountId!, debit: 0, credit: input.refundAmount }] : []),
        ...(input.forfeitAmount > 0 ? [{ accountId: forfeitIncomeId, debit: 0, credit: input.forfeitAmount }] : []),
      ];
      fixupEntry = await postJournalEntry(
        ctx,
        { entryDate: new Date(), reference: allocation.id, memo: `Asset allocation cancellation settlement — ${allocation.id}`, lines },
        tx,
      );
    }

    const updatedAllocation = await tx.assetAllocation.update({
      where: { id: allocation.id, ...orgScope(ctx) },
      data: { status: "CANCELLED", cancelledById: ctx.userId, cancelledAt: new Date(), cancellationReason: existing.reason },
    });
    await tx.assetUnit.update({ where: { id: allocation.unitId, ...orgScope(ctx) }, data: { status: "AVAILABLE" } });
    const application = await tx.assetApplication.findUniqueOrThrow({ where: { id: allocation.applicationId, ...orgScope(ctx) } });
    if (application.status === "ALLOCATED") {
      await tx.assetApplication.update({ where: { id: application.id, ...orgScope(ctx) }, data: { status: "APPROVED" } });
    }
    await syncOwnershipStage(tx, allocation.id);

    const updatedCancellation = await tx.assetCancellation.update({
      where: { id, ...orgScope(ctx) },
      data: {
        status: "APPROVED",
        decidedById: ctx.userId,
        decidedAt: new Date(),
        finalRefundAmount: input.refundAmount,
        finalForfeitAmount: input.forfeitAmount,
        refundAccountId: input.refundAmount > 0 ? input.refundAccountId : null,
        refundJournalEntryId: fixupEntry?.id ?? null,
      },
    });

    await logAudit(ctx, {
      action: "ASSET_CANCELLATION_APPROVED",
      entityType: "AssetCancellation",
      entityId: id,
      before: existing,
      after: { ...updatedCancellation, allocationStatus: updatedAllocation.status },
    });
    return updatedCancellation;
  });
}
