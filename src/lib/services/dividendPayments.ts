import { db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import { notifyMember, notifyMany, activeStaffUserIds } from "./notifications";
import { paginate } from "@/lib/pagination";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { DividendClaimStatus } from "@prisma/client";

function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "dividend.manage")) throw new ForbiddenError("dividend.manage");
}
function requireProcess(ctx: Ctx) {
  if (!can(ctx.role, "payments.manage")) throw new ForbiddenError("payments.manage");
}
function requireView(ctx: Ctx) {
  if (!can(ctx.role, "dividend.view")) throw new ForbiddenError("dividend.view");
}

/** Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection (lib/db.ts). */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

const MAX_PROOF_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_PROOF_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export interface ProofFileInput {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

function validateProofFile(file: ProofFileInput) {
  if (file.data.byteLength === 0) throw new Error("The attached proof-of-payment file is empty.");
  if (file.data.byteLength > MAX_PROOF_FILE_SIZE) throw new Error("Proof-of-payment file must be 5MB or smaller.");
  if (!ALLOWED_PROOF_MIME_TYPES.includes(file.mimeType)) {
    throw new Error("Proof-of-payment file must be a JPEG, PNG, WEBP image or a PDF.");
  }
}

export async function listClaims(
  ctx: Ctx,
  declarationId: string,
  opts: { page: number; pageSize: number; status?: DividendClaimStatus; paymentMethod?: "BANK" | "REINVEST" },
) {
  requireView(ctx);
  const where = {
    declarationId,
    status: opts.status,
    paymentMethod: opts.paymentMethod,
    ...orgScope(ctx),
  };
  const [items, total] = await Promise.all([
    db.dividendClaim.findMany({
      where,
      include: { member: { select: { membershipNumber: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      // The raw file bytes are never needed to render the list — fetched separately via
      // getPaymentProof() only when someone actually opens the attachment.
      omit: { proofOfPaymentData: true },
    }),
    db.dividendClaim.count({ where }),
  ]);
  return paginate(items, total, opts.page, opts.pageSize);
}

/** Streams the attached receipt/screenshot back out, for the API route that serves it. */
export async function getPaymentProof(ctx: Ctx, claimId: string) {
  requireView(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({
    where: { id: claimId, ...orgScope(ctx) },
    select: { proofOfPaymentFileName: true, proofOfPaymentMimeType: true, proofOfPaymentData: true },
  });
  if (!claim.proofOfPaymentData) throw new Error("No proof-of-payment file is attached to this claim.");
  return claim as { proofOfPaymentFileName: string; proofOfPaymentMimeType: string; proofOfPaymentData: Buffer };
}

/** No automated account-resolution integration exists (per the spec's own "only if genuinely
 * required" rule) — this is a staff process control instead: whoever checks the claimed bank
 * details against some independent source (a prior statement, a call to the member, etc.)
 * ticks this off, and approveForPayment() below refuses to proceed for a BANK claim until it
 * has been. Snapshots the verifying actor, same shape as approvedById/processedById. */
export async function verifyBankDetails(ctx: Ctx, claimId: string) {
  if (!can(ctx.role, "dividend.manage") && !can(ctx.role, "payments.manage")) {
    throw new ForbiddenError("dividend.manage");
  }
  const claim = await db.dividendClaim.findUniqueOrThrow({
    where: { id: claimId, ...orgScope(ctx) },
    include: { declaration: true, member: { select: { fullName: true } } },
  });
  if (claim.paymentMethod !== "BANK") throw new Error("Only bank-payment claims need bank-detail verification.");
  if (claim.status !== "CLAIMED" && claim.status !== "PENDING_VERIFICATION") {
    throw new Error(`Cannot verify bank details from status ${claim.status}.`);
  }
  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: {
      bankVerifiedAt: new Date(),
      bankVerifiedById: ctx.userId,
      bankVerifiedByName: ctx.name,
      // Advances the staff verification queue (see claimDividend() in dividendClaims.ts); a
      // claim already past that queue (e.g. re-verified after a resolved dispute, already CLAIMED)
      // is left at its current status.
      ...(claim.status === "PENDING_VERIFICATION" ? { status: "CLAIMED" as const } : {}),
    },
  });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_BANK_VERIFIED",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { bankVerifiedAt: null, status: claim.status },
    after: { bankVerifiedAt: updated.bankVerifiedAt, bankVerifiedById: ctx.userId, status: updated.status },
  });
  const adminIds = await activeStaffUserIds("dividend.manage");
  await notifyMany(adminIds, {
    category: "DIVIDEND_APPROVAL_NEEDED",
    title: `${claim.declaration.year} dividend claim ready for approval`,
    body: `${claim.member.fullName}'s bank details have been verified — this claim is ready to approve for payment.`,
    linkHref: `/dividends/${claim.declarationId}/claims`,
  });
  return updated;
}

/** Automatic-payment-method only: a claim parked at MISSING_BANK_DETAILS because the member had
 * no (or incomplete) bank details on file when their declaration was approved. Re-reads the
 * member's current profile and, if it's now complete, moves the claim into the same
 * PENDING_VERIFICATION state a freshly-created claim starts at — clearing the "exception" so it
 * re-enters the normal verify -> approve -> process pipeline. Refuses otherwise so staff get a
 * clear reason rather than a silent no-op. */
export async function recheckBankDetails(ctx: Ctx, claimId: string) {
  requireManage(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({
    where: { id: claimId, ...orgScope(ctx) },
    include: { member: { select: { fullName: true, bankName: true, bankAccountNumber: true, bankAccountName: true } } },
  });
  if (claim.status !== "MISSING_BANK_DETAILS") {
    throw new Error(`Only a claim parked for missing bank details can be rechecked (status: ${claim.status}).`);
  }
  const { bankName, bankAccountNumber, bankAccountName } = claim.member;
  if (!bankName?.trim() || !bankAccountNumber?.trim() || !bankAccountName?.trim()) {
    throw new Error(`${claim.member.fullName} still has no complete bank details on file — update their profile first.`);
  }

  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: {
      status: "PENDING_VERIFICATION",
      bankName: bankName.trim(),
      bankAccountNumber: bankAccountNumber.trim(),
      bankAccountName: bankAccountName.trim(),
    },
  });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_BANK_DETAILS_RECHECKED",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: "MISSING_BANK_DETAILS" },
    after: { status: "PENDING_VERIFICATION", bankName, bankAccountNumber, bankAccountName },
  });
  return updated;
}

/** Admin sign-off that a claimed bank payment is ready for the Treasurer to process — distinct
 * from the Treasurer's own "mark processed" step, matching the spec's separation between
 * approval and processing. Snapshots the approving actor (approvedById/approvedByName) so
 * markProcessed() below can hard-enforce that a different person completes the payment. */
export async function approveForPayment(ctx: Ctx, claimId: string) {
  requireManage(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({
    where: { id: claimId, ...orgScope(ctx) },
    include: { declaration: true, member: { select: { fullName: true } } },
  });
  if (claim.paymentMethod !== "BANK") throw new Error("Only bank-payment claims go through payment approval.");
  if (claim.status !== "CLAIMED" && claim.status !== "PENDING_VERIFICATION") {
    throw new Error(`Cannot approve for payment from status ${claim.status}.`);
  }
  if (!claim.bankVerifiedAt) {
    throw new Error("Bank details must be independently verified before this claim can be approved for payment.");
  }
  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: { status: "APPROVED_FOR_PAYMENT", approvedById: ctx.userId, approvedByName: ctx.name },
  });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_APPROVED_FOR_PAYMENT",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: claim.status },
    after: { status: "APPROVED_FOR_PAYMENT", approvedById: ctx.userId },
  });
  const staffIds = (await activeStaffUserIds("payments.manage")).filter((id) => id !== ctx.userId);
  await notifyMany(staffIds, {
    category: "DIVIDEND_PAYMENT_PENDING_STAFF",
    title: `${claim.declaration.year} dividend payment ready to process`,
    body: `${claim.member.fullName}'s ${claim.declaration.year} dividend claim has been approved for payment and is ready to process.`,
    linkHref: `/dividends/${claim.declarationId}/claims`,
  });
  return updated;
}

/** Optional staff bookkeeping step between approval and the final "mark paid" — lets whoever is
 * handling the bank transfer flag that it's in flight before confirming it cleared. Nothing else
 * requires this: markProcessed()/markFailed() below already accept APPROVED_FOR_PAYMENT directly,
 * so a Treasurer who doesn't need the extra step can skip straight to one of those. Separation of
 * duties applies here too, same as markProcessed()/markFailed() — the approver can't also be the
 * one who starts processing. */
export async function startProcessing(ctx: Ctx, claimId: string) {
  requireProcess(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({ where: { id: claimId, ...orgScope(ctx) }, include: { declaration: true } });
  if (claim.status !== "APPROVED_FOR_PAYMENT") {
    throw new Error(`Cannot start processing from status ${claim.status} — must be approved for payment first.`);
  }
  if (claim.approvedById && claim.approvedById === ctx.userId) {
    throw new Error(
      `Separation of duties: ${claim.approvedByName ?? "you"} already approved this claim for payment. A different authorized user must process the payment.`,
    );
  }
  const updated = await db.dividendClaim.update({ where: { id: claimId, ...orgScope(ctx) }, data: { status: "PAYMENT_PROCESSING" } });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_PAYMENT_PROCESSING",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: "APPROVED_FOR_PAYMENT" },
    after: { status: "PAYMENT_PROCESSING" },
  });
  await notifyMember(claim.memberId, {
    category: "DIVIDEND_PAYMENT_PROCESSING",
    title: `${claim.declaration.year} dividend payment processing`,
    body: `Your ${claim.declaration.year} dividend payment is now being processed. Reference ${claim.claimReference ?? ""}.`,
    linkHref: "/me/dividends",
  });
  return updated;
}

/** Never set automatically by generating an export — only by explicit staff confirmation that a
 * payment actually went through, per the spec's own "do not auto-mark Paid" rule. */
export async function markProcessed(
  ctx: Ctx,
  claimId: string,
  input: { paymentReference: string; paymentDate: Date; proofOfPaymentNote?: string; proofFile?: ProofFileInput },
) {
  requireProcess(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({ where: { id: claimId, ...orgScope(ctx) }, include: { declaration: true } });
  if (claim.status !== "APPROVED_FOR_PAYMENT" && claim.status !== "PAYMENT_PROCESSING") {
    throw new Error(`Cannot mark paid from status ${claim.status} — must be approved for payment first.`);
  }
  if (claim.approvedById && claim.approvedById === ctx.userId) {
    throw new Error(
      `Separation of duties: ${claim.approvedByName ?? "you"} already approved this claim for payment. A different authorized user must process the payment.`,
    );
  }
  if (!input.paymentReference.trim()) throw new Error("Payment reference is required.");
  if (input.proofFile) validateProofFile(input.proofFile);

  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: {
      status: "PAID",
      paymentReference: input.paymentReference.trim(),
      paymentDate: input.paymentDate,
      proofOfPaymentNote: input.proofOfPaymentNote?.trim() || null,
      processedById: ctx.userId,
      ...(input.proofFile
        ? {
            proofOfPaymentFileName: input.proofFile.fileName,
            proofOfPaymentMimeType: input.proofFile.mimeType,
            proofOfPaymentData: new Uint8Array(input.proofFile.data),
          }
        : {}),
    },
    omit: { proofOfPaymentData: true },
  });

  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_PAID",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: claim.status },
    after: { status: "PAID", paymentReference: input.paymentReference, paymentDate: input.paymentDate },
  });

  await notifyMember(claim.memberId, {
    category: "DIVIDEND_PAYMENT_CONFIRMATION",
    title: `${claim.declaration.year} dividend paid`,
    body: `Your ${claim.declaration.year} dividend has been paid. Reference ${input.paymentReference}.`,
    linkHref: "/me/dividends",
  });
  await maybeNotifyReconciliationNeeded(claim.declarationId);
  return updated;
}

/** A failed payment moves the claim to DISPUTED — a visible queue for staff to investigate —
 * rather than quietly resetting it to CLAIMED as earlier versions did. See resolveDispute()
 * below for how a claim leaves this status once sorted out. */
export async function markFailed(ctx: Ctx, claimId: string, reason: string) {
  requireProcess(ctx);
  if (!reason.trim()) throw new Error("A reason is required to mark a payment as failed.");
  const claim = await db.dividendClaim.findUniqueOrThrow({ where: { id: claimId, ...orgScope(ctx) }, include: { declaration: true } });
  if (claim.status !== "APPROVED_FOR_PAYMENT" && claim.status !== "PAYMENT_PROCESSING") {
    throw new Error(`Cannot mark failed from status ${claim.status}.`);
  }
  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: { status: "DISPUTED", disputeNote: reason.trim() },
  });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_PAYMENT_FAILED",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: claim.status },
    after: { status: "DISPUTED", reason },
  });
  await notifyMember(claim.memberId, {
    category: "DIVIDEND_PAYMENT_FAILED",
    title: `${claim.declaration.year} dividend payment failed`,
    body: `Your dividend payment could not be completed (${reason.trim()}). Please check your bank details and contact the cooperative office.`,
    linkHref: "/me/dividends",
  });
  return updated;
}

/** Sends a DISPUTED claim back into the flow once staff have sorted out whatever caused the
 * payment to fail — back to PENDING_VERIFICATION (not straight to CLAIMED), on the assumption
 * that a failed BANK payment is most often caused by bad bank details, so re-verifying them is
 * the safer default rather than silently reusing the old, now-suspect bankVerifiedAt. The
 * original disputeNote (why it failed) is kept on the record; `note` is only for the audit log. */
export async function resolveDispute(ctx: Ctx, claimId: string, note?: string) {
  requireManage(ctx);
  const claim = await db.dividendClaim.findUniqueOrThrow({ where: { id: claimId, ...orgScope(ctx) } });
  if (claim.status !== "DISPUTED") throw new Error(`Cannot resolve a dispute from status ${claim.status} — this claim is not disputed.`);
  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: { status: "PENDING_VERIFICATION", bankVerifiedAt: null, bankVerifiedById: null, bankVerifiedByName: null },
  });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_DISPUTE_RESOLVED",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: "DISPUTED" },
    after: { status: "PENDING_VERIFICATION", note: note?.trim() || null },
  });
  return updated;
}

const CANCELLABLE_STATUSES: DividendClaimStatus[] = [
  "AWAITING_CLAIM",
  "CLAIMED",
  "PENDING_VERIFICATION",
  "APPROVED_FOR_PAYMENT",
  "DISPUTED",
  "MISSING_BANK_DETAILS",
  "EXPIRED_UNCLAIMED",
];

/** Admin-only, terminal — cancels a claim before any money has actually moved. Gated by an
 * explicit role check inside the service (same pattern as Complaints' Admin-only-once-escalated
 * rule), not a separate permission, since dividend.manage alone also covers Treasurer. */
export async function cancelClaim(ctx: Ctx, claimId: string, reason: string) {
  requireManage(ctx);
  if (ctx.role !== "ADMIN") throw new Error("Only an Admin can cancel a dividend claim.");
  if (!reason.trim()) throw new Error("A reason is required to cancel a claim.");
  const claim = await db.dividendClaim.findUniqueOrThrow({ where: { id: claimId, ...orgScope(ctx) }, include: { declaration: true } });
  if (claim.status === "CANCELLED") throw new Error("This claim is already cancelled.");
  if (!CANCELLABLE_STATUSES.includes(claim.status)) {
    throw new Error(`Cannot cancel a claim with status ${claim.status} — money has already moved or been reinvested.`);
  }
  const updated = await db.dividendClaim.update({
    where: { id: claimId, ...orgScope(ctx) },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelledByName: ctx.name, cancelReason: reason.trim() },
  });
  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_CANCELLED",
    entityType: "DividendClaim",
    entityId: claimId,
    before: { status: claim.status },
    after: { status: "CANCELLED", reason: reason.trim() },
  });
  await notifyMember(claim.memberId, {
    category: "DIVIDEND_CLAIM_CANCELLED",
    title: `${claim.declaration.year} dividend claim cancelled`,
    body: `Your ${claim.declaration.year} dividend claim has been cancelled by the cooperative (${reason.trim()}). Contact the cooperative office if you have questions.`,
    linkHref: "/me/dividends",
  });
  await maybeNotifyReconciliationNeeded(claim.declarationId);
  return updated;
}

const TERMINAL_CLAIM_STATUSES: DividendClaimStatus[] = ["PAID", "REINVESTED", "EXPIRED_REINVESTED", "CANCELLED"];

/** Fires once per declaration, the moment every one of its claims has reached a terminal status
 * (paid, reinvested, expired-to-savings, or cancelled) with none still disputed or otherwise in
 * flight — notifies Admins the declaration is ready for a final reconciliation review. Several
 * call sites (here, cancelClaim() below, claimDividend()'s reinvest branch, and the expiry sweep)
 * all check defensively after their own transition; SurplusDeclaration.reconciliationNotifiedAt
 * guards against firing more than once. */
export async function maybeNotifyReconciliationNeeded(declarationId: string) {
  const declaration = await db.surplusDeclaration.findUnique({ where: { id: declarationId } });
  if (!declaration || declaration.reconciliationNotifiedAt) return;

  const [total, unsettled] = await Promise.all([
    db.dividendClaim.count({ where: { declarationId } }),
    db.dividendClaim.count({ where: { declarationId, status: { notIn: TERMINAL_CLAIM_STATUSES } } }),
  ]);
  if (total === 0 || unsettled > 0) return;

  const { count } = await db.surplusDeclaration.updateMany({
    where: { id: declarationId, reconciliationNotifiedAt: null },
    data: { reconciliationNotifiedAt: new Date() },
  });
  if (count === 0) return; // another call site already claimed this

  const adminIds = await activeStaffUserIds("dividend.manage");
  await notifyMany(adminIds, {
    category: "DIVIDEND_RECONCILIATION_NEEDED",
    title: `${declaration.year} dividend declaration fully settled`,
    body: `Every claim under the ${declaration.year} dividend declaration has reached a final status (paid, reinvested, or cancelled) — it's ready for a final reconciliation review.`,
    linkHref: `/dividends/${declarationId}/claims`,
  });
}

export interface Reconciliation {
  declared: number;
  paid: number;
  reinvested: number;
  expiredReinvested: number;
  outstanding: number;
  disputed: number;
  cancelled: number;
  missingBankDetails: number;
  unclaimed: number;
}

/** Declared = paid + reinvested + expired-reinvested + outstanding + disputed + cancelled +
 * missingBankDetails + unclaimed. Surfaced as-computed, never forced to balance. */
export async function reconciliation(ctx: Ctx, declarationId: string): Promise<Reconciliation> {
  requireView(ctx);
  const claims = await db.dividendClaim.findMany({ where: { declarationId, ...orgScope(ctx) }, omit: { proofOfPaymentData: true } });
  const allocations = await db.dividendAllocation.findMany({ where: { declarationId, ...orgScope(ctx) } });
  const byMember = new Map(claims.map((c) => [c.memberId, c]));

  let declared = 0;
  let paid = 0;
  let reinvested = 0;
  let expiredReinvested = 0;
  let outstanding = 0;
  let disputed = 0;
  let cancelled = 0;
  let missingBankDetails = 0;
  let unclaimed = 0;

  for (const a of allocations) {
    const amount = num(a.totalDividend);
    if (amount <= 0) continue;
    declared += amount;
    const claim = byMember.get(a.memberId);
    switch (claim?.status) {
      case "PAID":
        paid += amount;
        break;
      case "REINVESTED":
        reinvested += amount;
        break;
      case "EXPIRED_REINVESTED":
        expiredReinvested += amount;
        break;
      case "DISPUTED":
        disputed += amount;
        break;
      case "CANCELLED":
        cancelled += amount;
        break;
      case "MISSING_BANK_DETAILS":
        missingBankDetails += amount;
        break;
      case "EXPIRED_UNCLAIMED":
        unclaimed += amount;
        break;
      default:
        outstanding += amount;
    }
  }

  return {
    declared: round2(declared),
    paid: round2(paid),
    reinvested: round2(reinvested),
    expiredReinvested: round2(expiredReinvested),
    outstanding: round2(outstanding),
    disputed: round2(disputed),
    cancelled: round2(cancelled),
    missingBankDetails: round2(missingBankDetails),
    unclaimed: round2(unclaimed),
  };
}

export async function getClaimsForExport(ctx: Ctx, declarationId: string) {
  requireView(ctx);
  return db.dividendClaim.findMany({
    where: { declarationId, ...orgScope(ctx) },
    include: { member: { select: { membershipNumber: true, fullName: true } } },
    orderBy: { createdAt: "asc" },
    omit: { proofOfPaymentData: true },
  });
}
