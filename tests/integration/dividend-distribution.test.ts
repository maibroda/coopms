import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { declareOrRecomputeDraft, approveDeclaration } from "@/lib/services/dividends";
import {
  verifyBankDetails,
  approveForPayment,
  markProcessed,
  markFailed,
  resolveDispute,
  recheckBankDetails,
  reconciliation,
} from "@/lib/services/dividendPayments";
import { processDueRemindersAndExpiry, extendClaimDeadline } from "@/lib/services/dividendReminders";
import type { Ctx } from "@/lib/auth/context";

// This feature's declarations use their own dedicated year range (2050-2054) to avoid colliding
// with the years other dividend test files use. The global CooperativeSettings default is never
// toggled in these tests (beyond the one dedicated test for the snapshot behavior itself, which
// restores it immediately) — every declaration here is forced to AUTOMATIC_BANK via a direct
// row update after declareOrRecomputeDraft(), so this file never races other parallel test files
// that read/write the shared CooperativeSettings singleton.
describe("Flexible dividend distribution (Automatic Bank Payment)", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;

  beforeAll(async () => {
    const oldDeclarations = await db.surplusDeclaration.findMany({ where: { year: { gte: 2050, lte: 2054 } } });
    for (const d of oldDeclarations) {
      await db.$transaction([
        db.dividendClaim.deleteMany({ where: { declarationId: d.id } }),
        db.dividendScenarioAllocation.deleteMany({ where: { allocation: { declarationId: d.id } } }),
        db.dividendScenarioSnapshot.deleteMany({ where: { declarationId: d.id } }),
        db.dividendAllocation.deleteMany({ where: { declarationId: d.id } }),
        db.surplusDeclaration.deleteMany({ where: { id: d.id } }),
      ]);
    }
    await db.user.deleteMany({ where: { email: { contains: "divdist-" } } });

    const admin = await createUser({ email: "divdist-admin@test.local", password: "Password123!", name: "Dist Admin", role: "ADMIN" });
    const treasurer = await createUser({ email: "divdist-treasurer@test.local", password: "Password123!", name: "Dist Treasurer", role: "TREASURER" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
  });

  afterAll(async () => db.$disconnect());

  async function makeMember(suffix: string, bank?: { bankName: string; bankAccountNumber: string; bankAccountName: string }) {
    return createMember(adminCtx, {
      firstName: "Dist",
      lastName: suffix,
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1000000,
      ...bank,
    });
  }

  async function declareAutomatic(year: number, surplus: number) {
    const d = await declareOrRecomputeDraft(adminCtx, { year, declaredSurplus: surplus });
    await db.surplusDeclaration.update({ where: { id: d.id }, data: { distributionMethod: "AUTOMATIC_BANK" } });
    return d;
  }

  it("snapshots the org-wide default distribution method onto each new declaration", async () => {
    const { setDividendDistributionMethod, getSettings } = await import("@/lib/services/settings");
    const before = await getSettings();
    expect(before.dividendDistributionMethod).toBe("CLAIM_BASED");

    await setDividendDistributionMethod(adminCtx, "AUTOMATIC_BANK");
    try {
      const d = await declareOrRecomputeDraft(adminCtx, { year: 2050, declaredSurplus: 100000 });
      expect(d.distributionMethod).toBe("AUTOMATIC_BANK");
    } finally {
      await setDividendDistributionMethod(adminCtx, "CLAIM_BASED");
    }

    const after = await declareOrRecomputeDraft(adminCtx, { year: 2050, declaredSurplus: 110000 });
    expect(after.distributionMethod).toBe("CLAIM_BASED");
  });

  it("approving an automatic-bank declaration creates claims directly, split by bank-details completeness, with no claim deadline", async () => {
    const memberWithBank = await makeMember("WithBank", { bankName: "Test Bank", bankAccountNumber: "1111111111", bankAccountName: "Dist WithBank" });
    const memberNoBank = await makeMember("NoBank");

    const d = await declareAutomatic(2051, 200000);
    const approved = await approveDeclaration(adminCtx, d.id, {});
    expect(approved.claimDeadline).toBeNull();
    expect(approved.status).toBe("APPROVED");

    const claimWithBank = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberWithBank.id } });
    expect(claimWithBank.status).toBe("PENDING_VERIFICATION");
    expect(claimWithBank.paymentMethod).toBe("BANK");
    expect(claimWithBank.claimReference).toBeTruthy();
    expect(claimWithBank.claimDeadline).toBeNull();

    const claimNoBank = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberNoBank.id } });
    expect(claimNoBank.status).toBe("MISSING_BANK_DETAILS");

    const anyAwaiting = await db.dividendClaim.count({ where: { declarationId: d.id, status: "AWAITING_CLAIM" } });
    expect(anyAwaiting).toBe(0);

    const recon = await reconciliation(adminCtx, d.id);
    expect(recon.missingBankDetails).toBeGreaterThan(0);
  });

  it("recheckBankDetails refuses a claim still missing bank details, and clears it once the member's profile is complete", async () => {
    const memberNoBank = await makeMember("Recheck");
    const d = await declareAutomatic(2052, 150000);
    await approveDeclaration(adminCtx, d.id, {});
    const claim = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberNoBank.id } });
    expect(claim.status).toBe("MISSING_BANK_DETAILS");

    await expect(recheckBankDetails(adminCtx, claim.id)).rejects.toThrow(/no complete bank details/);

    await db.member.update({
      where: { id: memberNoBank.id },
      data: { bankName: "Test Bank", bankAccountNumber: "2222222222", bankAccountName: "Dist Recheck" },
    });
    const rechecked = await recheckBankDetails(adminCtx, claim.id);
    expect(rechecked.status).toBe("PENDING_VERIFICATION");
    expect(rechecked.bankAccountNumber).toBe("2222222222");
  });

  it("reuses the existing verify -> approve -> process pipeline unchanged, including the failed-payment retry path with no duplicate posting", async () => {
    const member = await makeMember("Pipeline", { bankName: "Test Bank", bankAccountNumber: "3333333333", bankAccountName: "Dist Pipeline" });
    const d = await declareAutomatic(2053, 300000);
    await approveDeclaration(adminCtx, d.id, {});
    const claim = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: member.id } });
    expect(claim.status).toBe("PENDING_VERIFICATION");

    await verifyBankDetails(treasurerCtx, claim.id);
    const approved = await approveForPayment(adminCtx, claim.id);
    expect(approved.status).toBe("APPROVED_FOR_PAYMENT");

    const failed = await markFailed(treasurerCtx, claim.id, "Bank rejected the transfer");
    expect(failed.status).toBe("DISPUTED");

    const resolved = await resolveDispute(adminCtx, claim.id, "Retrying with corrected details");
    expect(resolved.status).toBe("PENDING_VERIFICATION");
    expect(resolved.bankVerifiedAt).toBeNull();

    await verifyBankDetails(treasurerCtx, claim.id);
    await approveForPayment(adminCtx, claim.id);
    const paid = await markProcessed(treasurerCtx, claim.id, { paymentReference: "PAYREF-AUTO-RETRY", paymentDate: new Date() });
    expect(paid.status).toBe("PAID");

    // Only ever one claim row for this member/declaration — retrying never duplicates it.
    const count = await db.dividendClaim.count({ where: { declarationId: d.id, memberId: member.id } });
    expect(count).toBe(1);
  });

  it("extendClaimDeadline requires Admin and a reason, and reopens unclaimed claims under the extended deadline", async () => {
    const member = await createMember(adminCtx, {
      firstName: "Dist",
      lastName: "Extend",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1000000,
    });

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2054, declaredSurplus: 100000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10000) });
    await db.surplusDeclaration.update({ where: { id: d.id }, data: { claimDeadline: new Date(Date.now() - 1000) } });
    await db.dividendClaim.updateMany({ where: { declarationId: d.id }, data: { claimDeadline: new Date(Date.now() - 1000) } });

    await processDueRemindersAndExpiry(adminCtx, d.id);
    const expired = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: member.id } });
    expect(expired.status).toBe("EXPIRED_UNCLAIMED");
    const reconBefore = await reconciliation(adminCtx, d.id);
    expect(reconBefore.unclaimed).toBeGreaterThan(0);

    const newDeadline = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await expect(extendClaimDeadline(treasurerCtx, d.id, newDeadline, "Members asked for more time")).rejects.toThrow(/permission/i);
    await expect(extendClaimDeadline(adminCtx, d.id, newDeadline, "")).rejects.toThrow(/reason/);

    await extendClaimDeadline(adminCtx, d.id, newDeadline, "Members asked for more time");
    const reopened = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: member.id } });
    expect(reopened.status).toBe("AWAITING_CLAIM");
    expect(reopened.claimDeadline?.getTime()).toBe(newDeadline.getTime());

    const declaration = await db.surplusDeclaration.findUniqueOrThrow({ where: { id: d.id } });
    expect(declaration.claimDeadline?.getTime()).toBe(newDeadline.getTime());

    const auditEntry = await db.auditLog.findFirstOrThrow({
      where: { action: "DIVIDEND_CLAIM_DEADLINE_EXTENDED", entityId: d.id },
      orderBy: { createdAt: "desc" },
    });
    expect(auditEntry).toBeTruthy();
  });
});
