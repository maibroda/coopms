import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { createLoan, recordManualLoanRepayment } from "@/lib/services/loans";
import { createSale, requestSale } from "@/lib/services/sales";
import {
  getSavingsContributionsReport,
  getLoanRepaymentReport,
  getSalesReport,
} from "@/lib/services/reports";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Operational reports — Savings & Contributions, Loan Repayment, Sales", () => {
  let adminCtx: Ctx;
  let memberCtx: Ctx;
  let memberAId: string;
  let memberBId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.dividendAllocation.deleteMany(),
      db.surplusDeclaration.deleteMany(),
      db.paymentClaim.deleteMany(),
      db.auditLog.deleteMany(),
      db.cooperativeSettings.deleteMany(),
      db.deductionScheduleRun.deleteMany(),
      db.loanRepayment.deleteMany(),
      db.productRepayment.deleteMany(),
      db.loan.deleteMany(),
      db.productSale.deleteMany(),
      db.contribution.deleteMany(),
      db.user.deleteMany(),
      db.member.deleteMany(),
    ]);

    const admin = await createUser({ email: "reports-admin@test.local", password: "Password123!", name: "Reports Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    // Member A: no opening balance, contributions both before and inside the test period.
    const memberA = await createMember(adminCtx, {
      firstName: "Report",
      lastName: "MemberA",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 0,
    });
    memberAId = memberA.id;
    const memberAUser = await createUser({
      email: "reports-member-a@test.local",
      password: "Password123!",
      name: memberA.fullName,
      role: "MEMBER",
      memberId: memberA.id,
    });
    memberCtx = { userId: memberAUser.id, role: "MEMBER", name: memberAUser.name, email: memberAUser.email, memberId: memberA.id };

    await db.contribution.create({ data: { memberId: memberAId, month: new Date(Date.UTC(2026, 0, 1)), amount: 10000 } }); // Jan 2026 — before the window
    await db.contribution.create({ data: { memberId: memberAId, month: new Date(Date.UTC(2026, 2, 1)), amount: 15000 } }); // Mar 2026 — inside the window

    // Member B: only a carried-forward opening balance, no posted contributions at all.
    const memberB = await createMember(adminCtx, {
      firstName: "Report",
      lastName: "MemberB",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 250000,
    });
    memberBId = memberB.id;

    // A loan for Member A: 30,000 at 10% flat over 12 months (within the member's 37,500
    // eligibility cap, so no exception needed), repaid partly before and partly inside the
    // Feb–Apr 2026 window used by the loan-repayment test below.
    const loanA = await createLoan(adminCtx, {
      memberId: memberAId,
      loanAmount: 30000,
      interestRate: 10,
      durationMonths: 12,
      repaymentType: "FLAT",
      startMonth: "2026-01-01",
    });
    await recordManualLoanRepayment(adminCtx, loanA.id, { amount: 3000, paidOn: "2026-01-15" }); // before the window
    await recordManualLoanRepayment(adminCtx, loanA.id, { amount: 3000, paidOn: "2026-03-15" }); // inside the window

    // Product sales for Member A: one ACTIVE (counts), one PENDING (must be excluded from totals).
    // Member A's savings capacity (25,000) comfortably covers the 15,000 ACTIVE sale; the second
    // sale uses an exception reason purely to skip the capacity check — its PENDING status, not
    // its cost, is what this report must exclude.
    await createSale(adminCtx, {
      memberId: memberAId,
      itemName: "Test Phone",
      category: "PHONE",
      cost: 15000,
      interestRate: 5,
      durationMonths: 6,
      startMonth: "2026-03-01",
    });
    const pendingSale = await requestSale(memberCtx, {
      itemName: "Test Laptop",
      category: "LAPTOP",
      cost: 20000,
      interestRate: 5,
      durationMonths: 6,
      startMonth: "2026-03-01",
      exceptionReason: "Test fixture — exceeds routine capacity, not relevant to this report's assertions",
    });
    expect(pendingSale.status).toBe("PENDING");
  });

  afterAll(async () => db.$disconnect());

  it("computes opening/during/closing savings balances correctly across a period boundary", async () => {
    const report = await getSavingsContributionsReport(adminCtx, { mode: "range", from: "2026-02", to: "2026-04" });
    const rowA = report.items.find((r) => r.memberId === memberAId)!;
    expect(rowA.openingBalance).toBe(10000); // the Jan contribution only
    expect(rowA.contributionsDuringPeriod).toBe(15000); // the Mar contribution only
    expect(rowA.closingBalance).toBe(25000);

    const rowB = report.items.find((r) => r.memberId === memberBId)!;
    expect(rowB.openingBalance).toBe(250000); // opening balance carried forward, no contributions at all
    expect(rowB.contributionsDuringPeriod).toBe(0);
    expect(rowB.closingBalance).toBe(250000);
  });

  it("reports loan principal/interest separately from the combined outstandingBalance/balanceAfter fields", async () => {
    const loan = await db.loan.findFirstOrThrow({ where: { memberId: memberAId } });
    const report = await getLoanRepaymentReport(adminCtx, { mode: "range", from: "2026-02", to: "2026-04", memberId: memberAId });
    const row = report.items.find((r) => r.loanId === loan.id)!;

    // 30,000 principal + 10% flat interest over 12 months = 33,000 total repayment, so each
    // 3,000 payment is a mix of principal and interest, not a pure-principal figure.
    expect(row.openingOutstandingPrincipal).toBeLessThan(30000); // January's payment already reduced it
    expect(row.openingOutstandingPrincipal).toBeGreaterThan(0);
    expect(row.principalRepaid).toBeGreaterThan(0);
    expect(row.principalRepaid).toBeLessThan(3000); // less than the full payment — some of it was interest
    expect(row.interestRepaid).toBeGreaterThan(0);
    expect(row.closingOutstandingPrincipal).toBe(row.openingOutstandingPrincipal - row.principalRepaid);

    // The combined figure the app uses for collection purposes is a different number entirely —
    // this report must never equal it for "outstanding principal".
    expect(row.closingOutstandingPrincipal).not.toBe(Number(loan.outstandingBalance));
  });

  it("excludes PENDING sales from the Sales Report and its totals", async () => {
    const report = await getSalesReport(adminCtx, { mode: "range", from: "2026-02", to: "2026-04", memberId: memberAId });
    expect(report.items.every((r) => r.status !== "PENDING" && r.status !== "REJECTED")).toBe(true);
    expect(report.items.some((r) => r.itemName === "Test Laptop")).toBe(false);
    expect(report.items.some((r) => r.itemName === "Test Phone")).toBe(true);
    expect(report.totals.grossSales).toBe(15000);
  });

  it("rejects MEMBER-role access to all three operational report functions", async () => {
    await expect(getSavingsContributionsReport(memberCtx, { mode: "asOf" })).rejects.toThrow(ForbiddenError);
    await expect(getLoanRepaymentReport(memberCtx, { mode: "asOf" })).rejects.toThrow(ForbiddenError);
    await expect(getSalesReport(memberCtx, { mode: "asOf" })).rejects.toThrow(ForbiddenError);
  });
});
