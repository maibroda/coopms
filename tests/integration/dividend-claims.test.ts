import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { declareOrRecomputeDraft, approveDeclaration } from "@/lib/services/dividends";
import { claimDividend, getMyClaims } from "@/lib/services/dividendClaims";
import {
  verifyBankDetails,
  approveForPayment,
  startProcessing,
  markProcessed,
  markFailed,
  resolveDispute,
  cancelClaim,
  getPaymentProof,
  reconciliation,
  listClaims,
  maybeNotifyReconciliationNeeded,
} from "@/lib/services/dividendPayments";
import { processDueRemindersAndExpiry } from "@/lib/services/dividendReminders";
import { createScenario, listScenarios } from "@/lib/services/dividendScenarios";
import type { Ctx } from "@/lib/auth/context";

describe("Dividend claims, payments and expiry", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberACtx: Ctx;
  let memberBCtx: Ctx;
  let memberAId: string;
  let memberBId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.dividendClaim.deleteMany(),
      db.dividendScenarioAllocation.deleteMany(),
      db.dividendScenarioSnapshot.deleteMany(),
      db.dividendAllocation.deleteMany(),
      db.surplusDeclaration.deleteMany(),
      // dividendAllocationScenario is a shared global config table (like cooperativeSettings)
      // read by other test files running in parallel against the same database — never deleted
      // here, only lazily seeded once via listScenarios()'s ensureDefaults().
      db.notificationEvent.deleteMany(),
      db.auditLog.deleteMany(),
      db.cooperativeSettings.deleteMany(),
      db.deductionScheduleRun.deleteMany(),
      db.loanRepayment.deleteMany(),
      db.productRepayment.deleteMany(),
      db.loan.deleteMany(),
      db.productSale.deleteMany(),
      db.paymentClaim.deleteMany(),
      db.contribution.deleteMany(),
      db.shareCapitalContribution.deleteMany(),
      db.user.deleteMany(),
      db.member.deleteMany(),
    ]);

    const admin = await createUser({ email: "divclaims-admin@test.local", password: "Password123!", name: "Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "divclaims-treasurer@test.local", password: "Password123!", name: "Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    const memberA = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "A",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1000000,
      bankName: "Test Bank",
      bankAccountNumber: "0123456789",
      bankAccountName: "Claim A",
    });
    memberAId = memberA.id;
    const memberAUser = await createUser({ email: "divclaims-member-a@test.local", password: "Password123!", name: memberA.fullName, role: "MEMBER", memberId: memberA.id });
    memberACtx = { userId: memberAUser.id, role: "MEMBER", name: memberAUser.name, email: memberAUser.email, memberId: memberA.id };

    const memberB = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "B",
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
    memberBId = memberB.id;
    const memberBUser = await createUser({ email: "divclaims-member-b@test.local", password: "Password123!", name: memberB.fullName, role: "MEMBER", memberId: memberB.id });
    memberBCtx = { userId: memberBUser.id, role: "MEMBER", name: memberBUser.name, email: memberBUser.email, memberId: memberB.id };
  });

  afterAll(async () => db.$disconnect());

  it("rejects declaring with active scenarios that don't sum to 100%", async () => {
    await listScenarios(adminCtx); // seeds the default SAVINGS/LOAN_REPAYMENT scenarios on first read
    await db.dividendAllocationScenario.deleteMany({ where: { key: "TEST_EXTRA" } }); // leftover from a prior run of this file
    await createScenario(adminCtx, {
      key: "TEST_EXTRA",
      label: "Test extra",
      percentage: 0.1,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await expect(declareOrRecomputeDraft(adminCtx, { year: 2030, declaredSurplus: 1000000 })).rejects.toThrow(/100%/);
    // Never referenced by a snapshot (the declare above rejected before writing anything), so it
    // can be deleted outright rather than merely disabled — keeps a rerun of this file idempotent.
    await db.dividendAllocationScenario.deleteMany({ where: { key: "TEST_EXTRA" } });
  });

  it("declares, approves with a claim deadline, and creates one claim per qualifying member", async () => {
    const d = await declareOrRecomputeDraft(adminCtx, { year: 2030, declaredSurplus: 1000000 });
    const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    await approveDeclaration(adminCtx, d.id, { claimDeadline: future, reminderStage1Days: 7, reminderStage2Days: 3, reminderStage3Days: 1 });

    const claims = await getMyClaims(memberACtx);
    expect(claims.length).toBe(1);
    expect(claims[0].status).toBe("AWAITING_CLAIM");
    expect(Number(claims[0].declaration.year)).toBe(2030);
  });

  it("lets a member claim by bank transfer, and rejects a duplicate claim attempt", async () => {
    const [claim] = await getMyClaims(memberACtx);
    const updated = await claimDividend(memberACtx, {
      claimId: claim.id,
      paymentMethod: "BANK",
      bankName: "Test Bank",
      bankAccountNumber: "0123456789",
      bankAccountName: "Claim A",
    });
    expect(updated.status).toBe("PENDING_VERIFICATION");
    expect(updated.claimReference).toBeTruthy();

    await expect(
      claimDividend(memberACtx, { claimId: claim.id, paymentMethod: "BANK", bankName: "x", bankAccountNumber: "1", bankAccountName: "x" }),
    ).rejects.toThrow(/already been claimed/);
  });

  it("lets a member reinvest their dividend, crediting exactly one new Contribution", async () => {
    const before = await db.contribution.count({ where: { memberId: memberBId } });
    const [claim] = await getMyClaims(memberBCtx);
    const updated = await claimDividend(memberBCtx, { claimId: claim.id, paymentMethod: "REINVEST" });
    expect(updated.status).toBe("REINVESTED");
    const after = await db.contribution.count({ where: { memberId: memberBId } });
    expect(after).toBe(before + 1);
    const contribution = await db.contribution.findFirstOrThrow({ where: { memberId: memberBId }, orderBy: { createdAt: "desc" } });
    expect(contribution.source).toBe("DIVIDEND_REINVESTMENT");
  });

  it("blocks approval for payment until bank details are verified", async () => {
    const d = await db.surplusDeclaration.findUniqueOrThrow({ where: { year: 2030 } });
    const result = await listClaims(adminCtx, d.id, { page: 1, pageSize: 25 });
    const bankClaim = result.items.find((c) => c.memberId === memberAId)!;

    await expect(approveForPayment(adminCtx, bankClaim.id)).rejects.toThrow(/verified/i);

    const verified = await verifyBankDetails(treasurerCtx, bankClaim.id);
    expect(verified.bankVerifiedById).toBe(treasurerCtx.userId);
    expect(verified.status).toBe("CLAIMED");
  });

  it("treasurer can approve-for-payment and mark a bank claim paid; reconciliation ties out", async () => {
    const d = await db.surplusDeclaration.findUniqueOrThrow({ where: { year: 2030 } });
    const result = await listClaims(adminCtx, d.id, { page: 1, pageSize: 25 });
    const bankClaim = result.items.find((c) => c.memberId === memberAId)!;
    await approveForPayment(adminCtx, bankClaim.id);
    await markProcessed(treasurerCtx, bankClaim.id, { paymentReference: "PAYREF-1", paymentDate: new Date() });

    const recon = await reconciliation(adminCtx, d.id);
    const allocationA = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberAId } });
    const allocationB = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberBId } });
    expect(recon.paid).toBe(Number(allocationA.totalDividend));
    expect(recon.reinvested).toBe(Number(allocationB.totalDividend));
    expect(recon.declared).toBe(recon.paid + recon.reinvested + recon.outstanding + recon.disputed + recon.cancelled + recon.expiredReinvested);
  });

  it("blocks the same user from both approving and processing a payment (separation of duties)", async () => {
    const memberD = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "D",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1500000,
      bankName: "Test Bank",
      bankAccountNumber: "0987654321",
      bankAccountName: "Claim D",
    });
    const memberDUser = await createUser({ email: "divclaims-member-d@test.local", password: "Password123!", name: memberD.fullName, role: "MEMBER", memberId: memberD.id });
    const memberDCtx: Ctx = { userId: memberDUser.id, role: "MEMBER", name: memberDUser.name, email: memberDUser.email, memberId: memberD.id };

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2032, declaredSurplus: 200000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000) });
    const [claim] = await getMyClaims(memberDCtx);
    await claimDividend(memberDCtx, { claimId: claim.id, paymentMethod: "BANK", bankName: "Test Bank", bankAccountNumber: "0987654321", bankAccountName: "Claim D" });
    await verifyBankDetails(treasurerCtx, claim.id);

    const approved = await approveForPayment(adminCtx, claim.id);
    expect(approved.approvedById).toBe(adminCtx.userId);

    await expect(
      markProcessed(adminCtx, claim.id, { paymentReference: "PAYREF-SOD", paymentDate: new Date() }),
    ).rejects.toThrow(/[Ss]eparation of duties/);

    const paid = await markProcessed(treasurerCtx, claim.id, { paymentReference: "PAYREF-SOD", paymentDate: new Date() });
    expect(paid.status).toBe("PAID");
  });

  it("attaches and retrieves a proof-of-payment file, and rejects an oversized or wrong-type one", async () => {
    const memberE = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "E",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1200000,
      bankName: "Test Bank",
      bankAccountNumber: "0912345678",
      bankAccountName: "Claim E",
    });
    const memberEUser = await createUser({ email: "divclaims-member-e@test.local", password: "Password123!", name: memberE.fullName, role: "MEMBER", memberId: memberE.id });
    const memberECtx: Ctx = { userId: memberEUser.id, role: "MEMBER", name: memberEUser.name, email: memberEUser.email, memberId: memberE.id };

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2033, declaredSurplus: 150000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000) });
    const [claim] = await getMyClaims(memberECtx);
    await claimDividend(memberECtx, { claimId: claim.id, paymentMethod: "BANK", bankName: "Test Bank", bankAccountNumber: "0912345678", bankAccountName: "Claim E" });
    await verifyBankDetails(treasurerCtx, claim.id);
    await approveForPayment(adminCtx, claim.id);

    await expect(
      markProcessed(treasurerCtx, claim.id, {
        paymentReference: "PAYREF-OVERSIZE",
        paymentDate: new Date(),
        proofFile: { fileName: "too-big.png", mimeType: "image/png", data: Buffer.alloc(6 * 1024 * 1024) },
      }),
    ).rejects.toThrow(/5MB/);

    await expect(
      markProcessed(treasurerCtx, claim.id, {
        paymentReference: "PAYREF-WRONGTYPE",
        paymentDate: new Date(),
        proofFile: { fileName: "receipt.exe", mimeType: "application/x-msdownload", data: Buffer.from("x") },
      }),
    ).rejects.toThrow(/JPEG|PNG|WEBP|PDF/);

    const paid = await markProcessed(treasurerCtx, claim.id, {
      paymentReference: "PAYREF-PROOF",
      paymentDate: new Date(),
      proofFile: { fileName: "receipt.png", mimeType: "image/png", data: Buffer.from("fake-png-bytes") },
    });
    expect(paid.proofOfPaymentFileName).toBe("receipt.png");

    const proof = await getPaymentProof(adminCtx, claim.id);
    expect(proof.proofOfPaymentMimeType).toBe("image/png");
    expect(Buffer.from(proof.proofOfPaymentData).toString()).toBe("fake-png-bytes");
  });

  it("supports an optional 'start processing' step, still enforcing separation of duties", async () => {
    const memberF = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "F",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1300000,
      bankName: "Test Bank",
      bankAccountNumber: "0911111111",
      bankAccountName: "Claim F",
    });
    const memberFUser = await createUser({ email: "divclaims-member-f@test.local", password: "Password123!", name: memberF.fullName, role: "MEMBER", memberId: memberF.id });
    const memberFCtx: Ctx = { userId: memberFUser.id, role: "MEMBER", name: memberFUser.name, email: memberFUser.email, memberId: memberF.id };

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2034, declaredSurplus: 150000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000) });
    const [claim] = await getMyClaims(memberFCtx);
    await claimDividend(memberFCtx, { claimId: claim.id, paymentMethod: "BANK", bankName: "Test Bank", bankAccountNumber: "0911111111", bankAccountName: "Claim F" });
    await verifyBankDetails(treasurerCtx, claim.id);
    await approveForPayment(adminCtx, claim.id);

    await expect(startProcessing(adminCtx, claim.id)).rejects.toThrow(/[Ss]eparation of duties/);

    const processing = await startProcessing(treasurerCtx, claim.id);
    expect(processing.status).toBe("PAYMENT_PROCESSING");

    const paid = await markProcessed(treasurerCtx, claim.id, { paymentReference: "PAYREF-STARTPROC", paymentDate: new Date() });
    expect(paid.status).toBe("PAID");
  });

  it("moves a failed payment to Disputed, and resolveDispute sends it back for re-verification", async () => {
    const memberG = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "G",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1400000,
      bankName: "Test Bank",
      bankAccountNumber: "0922222222",
      bankAccountName: "Claim G",
    });
    const memberGUser = await createUser({ email: "divclaims-member-g@test.local", password: "Password123!", name: memberG.fullName, role: "MEMBER", memberId: memberG.id });
    const memberGCtx: Ctx = { userId: memberGUser.id, role: "MEMBER", name: memberGUser.name, email: memberGUser.email, memberId: memberG.id };

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2035, declaredSurplus: 150000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000) });
    const [claim] = await getMyClaims(memberGCtx);
    await claimDividend(memberGCtx, { claimId: claim.id, paymentMethod: "BANK", bankName: "Test Bank", bankAccountNumber: "0922222222", bankAccountName: "Claim G" });
    await verifyBankDetails(treasurerCtx, claim.id);
    await approveForPayment(adminCtx, claim.id);

    const failed = await markFailed(treasurerCtx, claim.id, "Account number does not exist");
    expect(failed.status).toBe("DISPUTED");
    expect(failed.disputeNote).toBe("Account number does not exist");

    const resolved = await resolveDispute(adminCtx, claim.id, "Member confirmed correct account");
    expect(resolved.status).toBe("PENDING_VERIFICATION");
    expect(resolved.bankVerifiedAt).toBeNull();
    // The original failure reason stays on record even after resolution.
    expect(resolved.disputeNote).toBe("Account number does not exist");

    await verifyBankDetails(treasurerCtx, claim.id);
    await approveForPayment(adminCtx, claim.id);
    const paid = await markProcessed(treasurerCtx, claim.id, { paymentReference: "PAYREF-DISPUTE", paymentDate: new Date() });
    expect(paid.status).toBe("PAID");
  });

  it("lets only an Admin cancel a claim, before money has moved, and reconciliation reflects it", async () => {
    const memberH = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "H",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1100000,
    });
    const memberHUser = await createUser({ email: "divclaims-member-h@test.local", password: "Password123!", name: memberH.fullName, role: "MEMBER", memberId: memberH.id });
    const memberHCtx: Ctx = { userId: memberHUser.id, role: "MEMBER", name: memberHUser.name, email: memberHUser.email, memberId: memberH.id };

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2036, declaredSurplus: 150000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000) });
    const [claim] = await getMyClaims(memberHCtx);

    // Treasurer has dividend.view but not dividend.manage, so they're rejected before even
    // reaching cancelClaim's own Admin-only check — belt and braces, both forbid it.
    await expect(cancelClaim(treasurerCtx, claim.id, "Member left the cooperative")).rejects.toThrow(/permission/i);
    await expect(cancelClaim(adminCtx, claim.id, "")).rejects.toThrow(/reason/i);

    const cancelled = await cancelClaim(adminCtx, claim.id, "Member left the cooperative");
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancelledById).toBe(adminCtx.userId);
    expect(cancelled.cancelReason).toBe("Member left the cooperative");

    await expect(cancelClaim(adminCtx, claim.id, "Again")).rejects.toThrow(/already cancelled/);

    const recon = await reconciliation(adminCtx, d.id);
    const allocation = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberH.id } });
    expect(recon.cancelled).toBe(Number(allocation.totalDividend));
  });

  it("refuses to cancel a claim once it has been paid", async () => {
    const d = await db.surplusDeclaration.findUniqueOrThrow({ where: { year: 2030 } });
    const result = await listClaims(adminCtx, d.id, { page: 1, pageSize: 25 });
    const paidClaim = result.items.find((c) => c.memberId === memberAId)!;
    expect(paidClaim.status).toBe("PAID");
    await expect(cancelClaim(adminCtx, paidClaim.id, "Changed my mind")).rejects.toThrow(/already moved/);
  });

  it("expiry is idempotent — a second run after the deadline does not re-expire or create a duplicate record", async () => {
    const pastDeadlineCtx = adminCtx;
    const memberC = await createMember(pastDeadlineCtx, {
      firstName: "Claim",
      lastName: "C",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 2000000,
    });

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2031, declaredSurplus: 500000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10000) });
    await new Promise((r) => setTimeout(r, 50));
    await db.surplusDeclaration.update({ where: { id: d.id }, data: { claimDeadline: new Date(Date.now() - 1000) } });
    await db.dividendClaim.updateMany({ where: { declarationId: d.id }, data: { claimDeadline: new Date(Date.now() - 1000) } });

    const first = await processDueRemindersAndExpiry(adminCtx, d.id);
    expect(first.expired).toBeGreaterThan(0);

    const claim = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberC.id } });
    expect(claim.status).toBe("EXPIRED_UNCLAIMED");
    // No money moves on expiry — it's an outstanding liability for admin review, not an
    // auto-reinvestment — so no Contribution row is ever created by this sweep.
    const contributionCountAfterFirst = await db.contribution.count({ where: { memberId: memberC.id } });
    expect(contributionCountAfterFirst).toBe(0);

    const second = await processDueRemindersAndExpiry(adminCtx, d.id);
    expect(second.expired).toBe(0);
    const contributionCountAfterSecond = await db.contribution.count({ where: { memberId: memberC.id } });
    expect(contributionCountAfterSecond).toBe(contributionCountAfterFirst);
  });

  it("fires the three previously-dead staff notification categories at the right moments, once each", async () => {
    const memberI = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "I",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1600000,
      bankName: "Test Bank",
      bankAccountNumber: "0933333333",
      bankAccountName: "Claim I",
    });
    const memberIUser = await createUser({ email: "divclaims-member-i@test.local", password: "Password123!", name: memberI.fullName, role: "MEMBER", memberId: memberI.id });
    const memberICtx: Ctx = { userId: memberIUser.id, role: "MEMBER", name: memberIUser.name, email: memberIUser.email, memberId: memberI.id };

    const memberJ = await createMember(adminCtx, {
      firstName: "Claim",
      lastName: "J",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 1700000,
    });
    const memberJUser = await createUser({ email: "divclaims-member-j@test.local", password: "Password123!", name: memberJ.fullName, role: "MEMBER", memberId: memberJ.id });
    const memberJCtx: Ctx = { userId: memberJUser.id, role: "MEMBER", name: memberJUser.name, email: memberJUser.email, memberId: memberJ.id };

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2037, declaredSurplus: 150000 });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000) });
    const [claimI] = await getMyClaims(memberICtx);
    const [claimJ] = await getMyClaims(memberJCtx);

    // This declaration also creates claims for every other qualifying member already in the
    // cooperative from earlier tests in this file — cancel those so I/J settling is actually
    // what fully settles the declaration, keeping the reconciliation-notification check below
    // deterministic rather than depending on unrelated tests' leftover state.
    const otherClaims = await db.dividendClaim.findMany({
      where: { declarationId: d.id, memberId: { notIn: [memberI.id, memberJ.id] }, status: "AWAITING_CLAIM" },
    });
    for (const c of otherClaims) await cancelClaim(adminCtx, c.id, "Test cleanup: not part of this scenario");

    // J reinvests and settles immediately, but I hasn't claimed yet — the declaration isn't
    // fully settled, so no reconciliation notification should fire yet.
    await claimDividend(memberJCtx, { claimId: claimJ.id, paymentMethod: "REINVEST" });
    let reconNotifications = await db.notificationEvent.findMany({
      where: { category: "DIVIDEND_RECONCILIATION_NEEDED", title: { contains: "2037" } },
    });
    expect(reconNotifications.length).toBe(0);

    await claimDividend(memberICtx, {
      claimId: claimI.id,
      paymentMethod: "BANK",
      bankName: "Test Bank",
      bankAccountNumber: "0933333333",
      bankAccountName: "Claim I",
    });
    await verifyBankDetails(treasurerCtx, claimI.id);

    // verifyBankDetails() notifies every Admin (dividend.manage) that the claim is ready to
    // approve — Treasurer doesn't hold dividend.manage, so only the Admin gets this one.
    const approvalNeeded = await db.notificationEvent.findMany({
      where: { userId: adminCtx.userId, category: "DIVIDEND_APPROVAL_NEEDED", title: { contains: "2037" } },
    });
    expect(approvalNeeded.length).toBe(1);
    expect(approvalNeeded[0].body).toContain(memberI.fullName);

    await approveForPayment(adminCtx, claimI.id);

    // approveForPayment() notifies every payments.manage staff member except whoever just
    // approved it — here that's the Admin, so only the Treasurer should get this one.
    const paymentPendingForTreasurer = await db.notificationEvent.findMany({
      where: { userId: treasurerCtx.userId, category: "DIVIDEND_PAYMENT_PENDING_STAFF", title: { contains: "2037" } },
    });
    expect(paymentPendingForTreasurer.length).toBe(1);
    const paymentPendingForAdmin = await db.notificationEvent.findMany({
      where: { userId: adminCtx.userId, category: "DIVIDEND_PAYMENT_PENDING_STAFF", title: { contains: "2037" } },
    });
    expect(paymentPendingForAdmin.length).toBe(0);

    await markProcessed(treasurerCtx, claimI.id, { paymentReference: "PAYREF-DEADCATS", paymentDate: new Date() });

    // Both claims (I=PAID, J=REINVESTED) are now terminal — the declaration is fully settled,
    // so the Admin should get exactly one reconciliation-needed notification.
    reconNotifications = await db.notificationEvent.findMany({
      where: { userId: adminCtx.userId, category: "DIVIDEND_RECONCILIATION_NEEDED", title: { contains: "2037" } },
    });
    expect(reconNotifications.length).toBe(1);
    const declaration = await db.surplusDeclaration.findUniqueOrThrow({ where: { id: d.id } });
    expect(declaration.reconciliationNotifiedAt).not.toBeNull();

    // Calling the check again (nothing left to settle) must not send a second notification.
    await maybeNotifyReconciliationNeeded(d.id);
    const reconNotificationsAfter = await db.notificationEvent.findMany({
      where: { userId: adminCtx.userId, category: "DIVIDEND_RECONCILIATION_NEEDED", title: { contains: "2037" } },
    });
    expect(reconNotificationsAfter.length).toBe(1);
  });

  it("a member cannot see another member's claims", async () => {
    const [claimA] = await getMyClaims(memberACtx);
    await expect(
      claimDividend(memberBCtx, { claimId: claimA.id, paymentMethod: "REINVEST" }),
    ).rejects.toThrow();
  });
});
