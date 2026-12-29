import { db } from "@/lib/db";
import { num } from "@/lib/money";
import { monthStart } from "@/lib/dates";
import { logAudit } from "./auditLog";
import { notifyMember } from "./notifications";
import { maybeNotifyReconciliationNeeded } from "./dividendPayments";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { DividendPaymentMethod } from "@prisma/client";

function requireSelf(ctx: Ctx) {
  if (!can(ctx.role, "self.view")) throw new ForbiddenError("self.view");
  if (!ctx.memberId) throw new ForbiddenError("self.view");
  return ctx.memberId;
}

/** Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection (lib/db.ts). */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

export function claimReference(declarationYear: number, memberId: string) {
  return `DIV-${declarationYear}-${memberId.slice(-6).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
}

export async function getMyClaims(ctx: Ctx) {
  const memberId = requireSelf(ctx);
  return db.dividendClaim.findMany({
    where: { memberId, ...orgScope(ctx) },
    include: { declaration: { select: { year: true, approvedAt: true } } },
    orderBy: { createdAt: "desc" },
    omit: { proofOfPaymentData: true },
  });
}

export async function getMyClaim(ctx: Ctx, claimId: string) {
  const memberId = requireSelf(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({
    where: { id: claimId, ...orgScope(ctx) },
    include: {
      declaration: { include: { scenarioSnapshots: true } },
      member: { select: { id: true } },
    },
  });
  if (claim.memberId !== memberId) throw new ForbiddenError("self.view");
  const allocation = await db.dividendAllocation.findUnique({
    where: { declarationId_memberId: { declarationId: claim.declarationId, memberId }, ...orgScope(ctx) },
    include: { scenarioAllocations: true },
  });
  return { claim, allocation };
}

/**
 * A member's own claim — payment-method choice, bank details, and for REINVEST, the savings
 * credit is posted immediately in the same transaction (not a separate treasurer step, since
 * there's no bank risk to verify). Guarded by the current-status check so a duplicate claim
 * attempt (double-click, resubmit) is rejected rather than double-posted.
 */
export async function claimDividend(
  ctx: Ctx,
  input: {
    claimId: string;
    paymentMethod: DividendPaymentMethod;
    bankName?: string;
    bankAccountNumber?: string;
    bankAccountName?: string;
  },
) {
  const memberId = requireSelf(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({ where: { id: input.claimId, ...orgScope(ctx) }, include: { declaration: true } });
  if (claim.memberId !== memberId) throw new ForbiddenError("self.view");
  if (claim.status !== "AWAITING_CLAIM") {
    throw new Error(`This dividend has already been claimed (status: ${claim.status}).`);
  }
  if (input.paymentMethod === "BANK" && (!input.bankName?.trim() || !input.bankAccountNumber?.trim() || !input.bankAccountName?.trim())) {
    throw new Error("Bank name, account number and account name are required for bank payment.");
  }

  const reference = claimReference(claim.declaration.year, memberId);

  const updated = await db.$transaction(async (tx) => {
    if (input.paymentMethod === "REINVEST") {
      const allocation = await tx.dividendAllocation.findUniqueOrThrow({
        where: { declarationId_memberId: { declarationId: claim.declarationId, memberId }, ...orgScope(ctx) },
      });
      const addAmount = num(allocation.totalDividend);
      // Contribution is keyed uniquely by (memberId, month), so if this month already has a
      // payroll contribution, the reinvested amount is added onto it rather than creating a
      // second row — but the original source label is left alone in that case (not
      // relabeled DIVIDEND_REINVESTMENT), since the row now holds mixed money. The DividendClaim
      // row + audit log remain the authoritative record of exactly how much was reinvested and
      // why; Contribution.source is only a reliable "fresh" discriminator when this created the row.
      const month = monthStart(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1);
      const existingContribution = await tx.contribution.findUnique({ where: { memberId_month: { memberId, month }, ...orgScope(ctx) } });
      await tx.contribution.upsert({
        where: { memberId_month: { memberId, month }, ...orgScope(ctx) },
        create: { memberId, month, amount: addAmount, source: "DIVIDEND_REINVESTMENT", ...orgScope(ctx) },
        update: { amount: (existingContribution ? num(existingContribution.amount) : 0) + addAmount },
      });

      return tx.dividendClaim.update({
        where: { id: input.claimId, ...orgScope(ctx) },
        data: { status: "REINVESTED", paymentMethod: "REINVEST", claimReference: reference, claimedAt: new Date() },
      });
    }

    return tx.dividendClaim.update({
      where: { id: input.claimId, ...orgScope(ctx) },
      data: {
        // Not "CLAIMED" — this is the start of a staff verification queue (see
        // verifyBankDetails() in dividendPayments.ts, which advances it to CLAIMED once an
        // independent check of the claimed bank details is done).
        status: "PENDING_VERIFICATION",
        paymentMethod: "BANK",
        bankName: input.bankName!.trim(),
        bankAccountNumber: input.bankAccountNumber!.trim(),
        bankAccountName: input.bankAccountName!.trim(),
        claimReference: reference,
        claimedAt: new Date(),
      },
    });
  });

  await logAudit(ctx, {
    action: input.paymentMethod === "REINVEST" ? "DIVIDEND_CLAIM_REINVESTED" : "DIVIDEND_CLAIM_SUBMITTED",
    entityType: "DividendClaim",
    entityId: claim.id,
    before: { status: claim.status },
    after: { status: updated.status, paymentMethod: input.paymentMethod, claimReference: reference },
  });

  await notifyMember(memberId, {
    category: input.paymentMethod === "REINVEST" ? "DIVIDEND_REINVESTMENT" : "DIVIDEND_CLAIM_CONFIRMATION",
    title: `${claim.declaration.year} dividend claim confirmed`,
    body:
      input.paymentMethod === "REINVEST"
        ? `Your ${claim.declaration.year} dividend has been reinvested into your savings. Reference ${reference}.`
        : `Your ${claim.declaration.year} dividend claim (${reference}) has been received and is awaiting payment processing.`,
    linkHref: "/me/dividends",
  });

  if (input.paymentMethod === "REINVEST") await maybeNotifyReconciliationNeeded(claim.declarationId);

  return updated;
}
