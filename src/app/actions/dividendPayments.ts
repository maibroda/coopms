"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/dividendPayments";
import * as reminders from "@/lib/services/dividendReminders";

export async function verifyBankDetailsAction(claimId: string, declarationId: string) {
  return act(
    "dividend.view",
    async (ctx) => {
      await svc.verifyBankDetails(ctx, claimId);
      return { message: "Bank details marked verified." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function approveForPaymentAction(claimId: string, declarationId: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.approveForPayment(ctx, claimId);
      return { message: "Claim approved for payment." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function markProcessedAction(
  claimId: string,
  declarationId: string,
  input: { paymentReference: string; paymentDate: string; proofOfPaymentNote?: string; proofFile?: File },
) {
  return act(
    "payments.manage",
    async (ctx) => {
      const { proofFile, ...rest } = input;
      const file =
        proofFile && proofFile.size > 0
          ? { fileName: proofFile.name, mimeType: proofFile.type, data: Buffer.from(await proofFile.arrayBuffer()) }
          : undefined;
      await svc.markProcessed(ctx, claimId, { ...rest, paymentDate: new Date(input.paymentDate), proofFile: file });
      return { message: "Payment recorded." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function markFailedAction(claimId: string, declarationId: string, reason: string) {
  return act(
    "payments.manage",
    async (ctx) => {
      await svc.markFailed(ctx, claimId, reason);
      return { message: "Payment marked as failed." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function startProcessingAction(claimId: string, declarationId: string) {
  return act(
    "payments.manage",
    async (ctx) => {
      await svc.startProcessing(ctx, claimId);
      return { message: "Payment marked as processing." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function resolveDisputeAction(claimId: string, declarationId: string, note?: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.resolveDispute(ctx, claimId, note);
      return { message: "Dispute resolved — claim sent back for bank-detail re-verification." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function cancelClaimAction(claimId: string, declarationId: string, reason: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.cancelClaim(ctx, claimId, reason);
      return { message: "Claim cancelled." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}

export async function processDueRemindersAndExpiryAction(declarationId: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      const result = await reminders.processDueRemindersAndExpiry(ctx, declarationId);
      return { message: `${result.remindersSent} reminder(s) sent, ${result.expired} claim(s) expired to unclaimed.` };
    },
    [`/dividends/${declarationId}/claims`, "/me", "/me/dividends"],
  );
}

export async function recheckBankDetailsAction(claimId: string, declarationId: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.recheckBankDetails(ctx, claimId);
      return { message: "Bank details found complete — claim is ready for verification." };
    },
    [`/dividends/${declarationId}/claims`],
  );
}
