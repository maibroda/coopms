import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { createLoan } from "@/lib/services/loans";
import { submitPaymentClaim, confirmPaymentClaim, rejectPaymentClaim } from "@/lib/services/paymentClaims";
import { num, round2 } from "@/lib/money";
import type { Ctx } from "@/lib/auth/context";

describe("Payment Claims: submit/confirm/reject", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberCtx: Ctx;
  let otherMemberCtx: Ctx;
  let activeLoanId: string;

  beforeAll(async () => {
    const existingMembers = await db.member.findMany({ where: { membershipNumber: { startsWith: "PCA" } }, select: { id: true } });
    const memberIds = existingMembers.map((m) => m.id);

    await db.$transaction([
      db.paymentClaim.deleteMany({ where: { reference: { startsWith: "PCA-" } } }),
      db.loanRepayment.deleteMany({ where: { reference: { startsWith: "PCA-" } } }),
      db.loan.deleteMany({ where: { note: "PCA test loan" } }),
      db.contribution.deleteMany({ where: { memberId: { in: memberIds } } }),
      db.user.deleteMany({ where: { email: { contains: "pca-" } } }),
      db.member.deleteMany({ where: { membershipNumber: { startsWith: "PCA" } } }),
    ]);

    const admin = await createUser({ email: "pca-admin@test.local", password: "Password123!", name: "PCA Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    const treasurer = await createUser({ email: "pca-treasurer@test.local", password: "Password123!", name: "PCA Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    const member = await createMember(adminCtx, {
      membershipNumber: "PCA-A",
      firstName: "Claim",
      lastName: "Actor",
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
    const memberUser = await createUser({
      email: "pca-member@test.local",
      password: "Password123!",
      name: member.fullName,
      role: "MEMBER",
      memberId: member.id,
    });
    memberCtx = { userId: memberUser.id, role: "MEMBER", name: member.fullName, email: memberUser.email, memberId: member.id };

    const otherMember = await createMember(adminCtx, {
      membershipNumber: "PCA-B",
      firstName: "Other",
      lastName: "Member",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
    });
    const otherMemberUser = await createUser({
      email: "pca-other@test.local",
      password: "Password123!",
      name: otherMember.fullName,
      role: "MEMBER",
      memberId: otherMember.id,
    });
    otherMemberCtx = {
      userId: otherMemberUser.id,
      role: "MEMBER",
      name: otherMember.fullName,
      email: otherMemberUser.email,
      memberId: otherMember.id,
    };

    const loan = await createLoan(adminCtx, {
      memberId: member.id,
      loanAmount: 50000,
      interestRate: 2,
      durationMonths: 12,
      repaymentType: "FLAT",
      startMonth: "2078-01-01",
      note: "PCA test loan",
    });
    activeLoanId = loan.id;
  }, 60000);

  afterAll(async () => {
    await db.$disconnect();
  });

  describe("submitPaymentClaim", () => {
    it("refuses a role without self.request", async () => {
      await expect(
        submitPaymentClaim(treasurerCtx, { target: "SAVINGS", amount: 1000, paidOn: "2078-02-01", reference: "PCA-NOPERM" }),
      ).rejects.toThrow();
    });

    it("refuses an amount that isn't greater than zero", async () => {
      await expect(
        submitPaymentClaim(memberCtx, { target: "SAVINGS", amount: 0, paidOn: "2078-02-01", reference: "PCA-ZERO" }),
      ).rejects.toThrow(/greater than zero/i);
    });

    it("refuses a blank reference", async () => {
      await expect(
        submitPaymentClaim(memberCtx, { target: "SAVINGS", amount: 1000, paidOn: "2078-02-01", reference: "   " }),
      ).rejects.toThrow(/reference/i);
    });

    it("refuses a LOAN claim with no loanId", async () => {
      await expect(
        submitPaymentClaim(memberCtx, { target: "LOAN", amount: 1000, paidOn: "2078-02-01", reference: "PCA-NOLOAN" }),
      ).rejects.toThrow(/select which loan/i);
    });

    it("refuses a LOAN claim against a loan that doesn't belong to the member", async () => {
      await expect(
        submitPaymentClaim(otherMemberCtx, { target: "LOAN", loanId: activeLoanId, amount: 1000, paidOn: "2078-02-01", reference: "PCA-WRONGOWNER" }),
      ).rejects.toThrow(/doesn't belong/i);
    });

    it("accepts a SAVINGS claim and leaves it PENDING without touching any balance", async () => {
      const before = await db.member.findUniqueOrThrow({ where: { id: memberCtx.memberId! } });
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 7500,
        paidOn: "2078-02-10",
        reference: "PCA-SAVINGS-OK",
      });

      expect(claim.status).toBe("PENDING");
      expect(num(claim.amount)).toBe(7500);
      const contributionsAfter = await db.contribution.count({ where: { memberId: memberCtx.memberId! } });
      expect(contributionsAfter).toBe(0);
      const after = await db.member.findUniqueOrThrow({ where: { id: memberCtx.memberId! } });
      expect(num(after.openingSavingsBalance)).toBe(num(before.openingSavingsBalance));

      const audit = await db.auditLog.findFirst({ where: { entityType: "PaymentClaim", entityId: claim.id, action: "PAYMENT_CLAIM_SUBMITTED" } });
      expect(audit).not.toBeNull();
    });

    it("accepts a LOAN claim against the member's own active loan without touching the loan balance yet", async () => {
      const loanBefore = await db.loan.findUniqueOrThrow({ where: { id: activeLoanId } });
      const claim = await submitPaymentClaim(memberCtx, {
        target: "LOAN",
        loanId: activeLoanId,
        amount: 5000,
        paidOn: "2078-02-11",
        reference: "PCA-LOAN-OK",
      });

      expect(claim.status).toBe("PENDING");
      expect(claim.loanId).toBe(activeLoanId);
      const loanAfter = await db.loan.findUniqueOrThrow({ where: { id: activeLoanId } });
      expect(num(loanAfter.outstandingBalance)).toBe(num(loanBefore.outstandingBalance));
    });
  });

  describe("confirmPaymentClaim", () => {
    it("refuses a role without payments.manage", async () => {
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 1000,
        paidOn: "2078-03-01",
        reference: "PCA-CONFIRM-NOPERM",
      });
      await expect(confirmPaymentClaim(memberCtx, claim.id)).rejects.toThrow();
    });

    it("refuses a claim that has already been reviewed", async () => {
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 1000,
        paidOn: "2078-03-02",
        reference: "PCA-CONFIRM-TWICE",
      });
      await confirmPaymentClaim(adminCtx, claim.id);
      await expect(confirmPaymentClaim(adminCtx, claim.id)).rejects.toThrow(/already been reviewed/i);
    });

    it("SAVINGS: creates a Contribution for that month, marks CONFIRMED, and records who/when", async () => {
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 6000,
        paidOn: "2078-04-05",
        reference: "PCA-CONFIRM-SAVINGS-NEW",
      });
      const updated = await confirmPaymentClaim(adminCtx, claim.id);

      expect(updated.status).toBe("CONFIRMED");
      expect(updated.reviewedById).toBe(adminCtx.userId);
      expect(updated.reviewedAt).not.toBeNull();

      const contribution = await db.contribution.findUnique({
        where: { memberId_month: { memberId: memberCtx.memberId!, month: new Date(Date.UTC(2078, 3, 1)) } },
      });
      expect(contribution).not.toBeNull();
      expect(num(contribution!.amount)).toBe(6000);

      const audit = await db.auditLog.findFirst({ where: { entityType: "PaymentClaim", entityId: claim.id, action: "PAYMENT_CLAIM_CONFIRMED" } });
      expect(audit).not.toBeNull();
    });

    it("SAVINGS: tops up an existing Contribution for that month rather than overwriting it", async () => {
      await db.contribution.create({
        data: { memberId: memberCtx.memberId!, month: new Date(Date.UTC(2078, 4, 1)), amount: 2000 },
      });
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 3000,
        paidOn: "2078-05-20",
        reference: "PCA-CONFIRM-SAVINGS-TOPUP",
      });
      await confirmPaymentClaim(adminCtx, claim.id);

      const contribution = await db.contribution.findUniqueOrThrow({
        where: { memberId_month: { memberId: memberCtx.memberId!, month: new Date(Date.UTC(2078, 4, 1)) } },
      });
      expect(num(contribution.amount)).toBe(5000);
    });

    it("LOAN: posts a manual repayment that reduces the loan's outstanding balance", async () => {
      const loanBefore = await db.loan.findUniqueOrThrow({ where: { id: activeLoanId } });
      const claim = await submitPaymentClaim(memberCtx, {
        target: "LOAN",
        loanId: activeLoanId,
        amount: 4000,
        paidOn: "2078-06-01",
        reference: "PCA-CONFIRM-LOAN",
      });
      await confirmPaymentClaim(adminCtx, claim.id);

      const loanAfter = await db.loan.findUniqueOrThrow({ where: { id: activeLoanId } });
      expect(num(loanAfter.outstandingBalance)).toBe(round2(num(loanBefore.outstandingBalance) - 4000));

      const repayment = await db.loanRepayment.findFirst({ where: { loanId: activeLoanId, reference: "PCA-CONFIRM-LOAN" } });
      expect(repayment).not.toBeNull();
      expect(repayment!.source).toBe("MANUAL");
    });
  });

  describe("rejectPaymentClaim", () => {
    it("refuses a role without payments.manage", async () => {
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 1000,
        paidOn: "2078-07-01",
        reference: "PCA-REJECT-NOPERM",
      });
      await expect(rejectPaymentClaim(memberCtx, claim.id, "no reason")).rejects.toThrow();
    });

    it("refuses a claim that has already been reviewed", async () => {
      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 1000,
        paidOn: "2078-07-02",
        reference: "PCA-REJECT-TWICE",
      });
      await rejectPaymentClaim(adminCtx, claim.id, "Could not verify.");
      await expect(rejectPaymentClaim(adminCtx, claim.id, "Still can't verify.")).rejects.toThrow(/already been reviewed/i);
    });

    it("marks REJECTED with the given reason and reviewer, and never touches any balance", async () => {
      const memberBefore = await db.member.findUniqueOrThrow({ where: { id: memberCtx.memberId! } });
      const contributionsBefore = await db.contribution.count({ where: { memberId: memberCtx.memberId! } });

      const claim = await submitPaymentClaim(memberCtx, {
        target: "SAVINGS",
        amount: 9000,
        paidOn: "2078-08-01",
        reference: "PCA-REJECT-CLEAN",
      });
      const updated = await rejectPaymentClaim(adminCtx, claim.id, "No matching bank transaction found.");

      expect(updated.status).toBe("REJECTED");
      expect(updated.rejectionReason).toBe("No matching bank transaction found.");
      expect(updated.reviewedById).toBe(adminCtx.userId);
      expect(updated.reviewedAt).not.toBeNull();

      const contributionsAfter = await db.contribution.count({ where: { memberId: memberCtx.memberId! } });
      expect(contributionsAfter).toBe(contributionsBefore);
      const memberAfter = await db.member.findUniqueOrThrow({ where: { id: memberCtx.memberId! } });
      expect(num(memberAfter.openingSavingsBalance)).toBe(num(memberBefore.openingSavingsBalance));

      const audit = await db.auditLog.findFirst({ where: { entityType: "PaymentClaim", entityId: claim.id, action: "PAYMENT_CLAIM_REJECTED" } });
      expect(audit).not.toBeNull();
    });

    it("rejecting a LOAN claim leaves the loan's outstanding balance untouched", async () => {
      const loanBefore = await db.loan.findUniqueOrThrow({ where: { id: activeLoanId } });
      const claim = await submitPaymentClaim(memberCtx, {
        target: "LOAN",
        loanId: activeLoanId,
        amount: 2000,
        paidOn: "2078-09-01",
        reference: "PCA-REJECT-LOAN",
      });
      await rejectPaymentClaim(adminCtx, claim.id, "Reference doesn't match any transfer.");

      const loanAfter = await db.loan.findUniqueOrThrow({ where: { id: activeLoanId } });
      expect(num(loanAfter.outstandingBalance)).toBe(num(loanBefore.outstandingBalance));
    });
  });
});
