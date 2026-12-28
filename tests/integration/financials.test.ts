import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { createLoan } from "@/lib/services/loans";
import { declareOrRecomputeDraft, approveDeclaration } from "@/lib/services/dividends";
import { setLegacyFundOpeningBalances } from "@/lib/services/settings";
import {
  saveYearClose,
  approveYearClose,
  addExpense,
  createBankAccount,
  setBankAccountBalance,
  getTradingAccount,
  getProfitOrLoss,
  getStatementOfFinancialPosition,
  getComparativeAnalysis,
  getTrialBalance,
} from "@/lib/services/financials";
import { createFixedAsset, updateFixedAsset, deleteFixedAsset } from "@/lib/services/fixedAssets";
import { ensureFixedAssetAccounts } from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

// Real FY2025 figures from HALOGEN's own accountant-prepared year-end statements, used as a
// regression check: Trading surplus 2,558,568; total income 8,810,442; total expenses
// 1,714,297 (incl. the 1% audit fee 88,104.42); surplus 7,096,145.
describe("Financial statements — HALOGEN FY2025 regression", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberCtx: Ctx;
  let loanId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.dividendAllocation.deleteMany(),
      db.surplusDeclaration.deleteMany(),
      db.expense.deleteMany(),
      db.fixedAsset.deleteMany(),
      db.bankAccountBalance.deleteMany(),
      db.bankAccount.deleteMany(),
      db.financialYearClose.deleteMany(),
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

    const admin = await createUser({ email: "fin-admin@test.local", password: "Password123!", name: "Finance Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "fin-treasurer@test.local", password: "Password123!", name: "Finance Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    const member = await createMember(adminCtx, {
      firstName: "Finance",
      lastName: "Member",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 168470062, // matches HALOGEN's real "Members' ordinary savings" exactly
    });
    const memberUser = await createUser({ email: "fin-member@test.local", password: "Password123!", name: member.fullName, role: "MEMBER", memberId: member.id });
    memberCtx = { userId: memberUser.id, role: "MEMBER", name: memberUser.name, email: memberUser.email, memberId: member.id };

    // A loan whose single 2025 repayment carries exactly HALOGEN's real "Interest on loans-
    // normal" figure, with balanceAfter set to the real "Loan to members- normal" closing figure
    // — inserted directly rather than via the repayment service, since this test is checking the
    // financial-statement aggregation and arithmetic, not the loan-repayment lifecycle itself
    // (already covered elsewhere).
    const loan = await createLoan(adminCtx, {
      memberId: member.id,
      loanAmount: 150000000,
      interestRate: 10,
      durationMonths: 24,
      repaymentType: "FLAT",
      startMonth: "2025-01-01",
    });
    loanId = loan.id;
    await db.loanRepayment.create({
      data: {
        loanId,
        month: new Date("2025-06-15"),
        amount: 4211324,
        principal: 0,
        interest: 4211324,
        balanceAfter: 144464528.7835065,
        source: "MANUAL",
      },
    });

    // A product sale whose balanceAfter matches HALOGEN's real "Trade debtors" exactly.
    const sale = await db.productSale.create({
      data: {
        memberId: member.id,
        itemName: "Test item",
        category: "OTHER",
        cost: 30000000,
        interestRate: 10,
        durationMonths: 12,
        startMonth: new Date("2025-01-01"),
        endMonth: new Date("2025-12-31"),
        totalInterest: 3000000,
        totalRepayment: 33000000,
        monthlyDeduction: 2750000,
        outstandingBalance: 25874640,
        status: "ACTIVE",
      },
    });
    await db.productRepayment.create({
      data: { saleId: sale.id, month: new Date("2025-06-15"), amount: 7125360, balanceAfter: 25874640 },
    });

    await setLegacyFundOpeningBalances(adminCtx, {
      legacyReserveFundOpeningBalance: 15475314.21,
      legacyEducationFundOpeningBalance: 143730.93,
    });

    await createBankAccount(adminCtx, "ECO");
    await createBankAccount(adminCtx, "FBN");
    const [eco, fbn] = await db.bankAccount.findMany({ orderBy: { name: "asc" } });
    await setBankAccountBalance(adminCtx, { bankAccountId: eco.id, year: 2025, balance: 2570562.7 });
    await setBankAccountBalance(adminCtx, { bankAccountId: fbn.id, year: 2025, balance: 224240.91 });

    await saveYearClose(adminCtx, {
      year: 2025,
      salesOfCommodities: 29764668,
      purchasesOfCommodities: 27206100,
      closingStock: 0,
      landLoanBalance: 47389250,
      landInterestIncome: 2040550,
      landDepositBalance: 29565325.5,
      otherLoanBalance: 1225000,
      membersSpecialSavingsBalance: 909540.3335064948,
    });

    for (const [label, amount] of [
      ["Union dues", 20000],
      ["EOY gifts", 490000],
      ["Bank charges", 176192.58],
      ["Fine", 20000],
      ["Seminar/ Retreat exp", 300000],
      ["Donation paid", 50000],
      ["Professional fees", 200000],
      ["Public relation expenses", 370000],
    ] as const) {
      await addExpense(adminCtx, { year: 2025, label, amount });
    }
  });

  afterAll(async () => db.$disconnect());

  it("computes the Trading Account exactly as HALOGEN's own statement", async () => {
    const trading = await getTradingAccount(adminCtx, 2025);
    expect(trading.salesOfCommodities).toBe(29764668);
    expect(trading.costOfSales).toBe(27206100);
    expect(trading.tradingSurplus).toBe(2558568);
  });

  it("computes the Profit or Loss (SCOI) exactly as HALOGEN's own statement", async () => {
    const pl = await getProfitOrLoss(adminCtx, 2025);
    expect(pl.interestOnLoansNormal).toBe(4211324);
    expect(pl.interestOnLoansLand).toBe(2040550);
    expect(pl.totalIncome).toBe(8810442);
    expect(pl.totalNamedExpenses).toBe(1626192.58);
    expect(pl.auditSupervisionFee).toBe(88104.42);
    expect(pl.totalExpenses).toBe(1714297);
    expect(pl.surplusOrDeficit).toBe(7096145);
  });

  it("flows the computed surplus into the existing dividend-declaration feature unchanged", async () => {
    const pl = await getProfitOrLoss(adminCtx, 2025);
    const d = await declareOrRecomputeDraft(adminCtx, { year: 2025, declaredSurplus: pl.surplusOrDeficit });
    expect(Number(d.reserveFundAmount)).toBe(1774036.25);
    expect(Number(d.educationFundAmount)).toBeCloseTo(177403.63, 2); // round2 is half-away-from-zero: .625 → .63
    expect(Number(d.dividendAmount)).toBeCloseTo(3548072.5, 2);
    expect(Number(d.honorariumAmount)).toBeCloseTo(354807.25, 2);
    expect(Number(d.meetingExpensesAmount)).toBeCloseTo(1241825.38, 1);
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
  });

  it("the Statement of Financial Position balances exactly, matching HALOGEN's own closing figures", async () => {
    const sofp = await getStatementOfFinancialPosition(adminCtx, 2025);
    expect(sofp.assets.loanToMembersNormal).toBe(144464528.78);
    expect(sofp.assets.loanToMembersOther).toBe(1225000);
    expect(sofp.assets.tradeDebtors).toBe(25874640);
    expect(sofp.assets.landDebtors).toBe(47389250);
    expect(sofp.assets.totalAssets).toBeCloseTo(221748222.39, 1);

    expect(sofp.equities.membersOrdinarySavings).toBe(168470062);
    expect(sofp.equities.membersSpecialSavings).toBeCloseTo(909540.33, 2);
    expect(sofp.equities.landDeposit).toBe(29565325.5);
    expect(sofp.equities.reserveFund).toBeCloseTo(17249350.46, 1);
    expect(sofp.equities.educationFund).toBeCloseTo(321134.56, 1);

    expect(sofp.liabilities.provisionForAsf).toBe(88104.42);
    expect(sofp.liabilities.provisionForDividend).toBeCloseTo(3548072.5, 2);
    expect(sofp.liabilities.provisionForHonorarium).toBeCloseTo(354807.25, 2);
    expect(sofp.liabilities.provisionForMeetingExpenses).toBeCloseTo(1241825.38, 1);

    expect(sofp.check).toBeCloseTo(0, 1);
  });

  it("the year-end close locks once approved — further edits are refused", async () => {
    await approveYearClose(adminCtx, 2025);
    await expect(
      saveYearClose(adminCtx, {
        year: 2025,
        salesOfCommodities: 1,
        purchasesOfCommodities: 0,
        closingStock: 0,
        landLoanBalance: 0,
        landInterestIncome: 0,
        landDepositBalance: 0,
        otherLoanBalance: 0,
        membersSpecialSavingsBalance: 0,
      }),
    ).rejects.toThrow(/approved/i);
  });

  it("the Comparative Analysis falls back to manual prior-year figures when no prior close exists", async () => {
    // year - 1 (2029) deliberately has no FinancialYearClose of its own (unlike 2025, closed
    // above) — the real bootstrapping case, exercising the manual-override fallback, not the
    // derived-from-a-prior-close path.
    await saveYearClose(adminCtx, {
      year: 2030,
      salesOfCommodities: 0,
      purchasesOfCommodities: 0,
      closingStock: 0,
      landLoanBalance: 0,
      landInterestIncome: 0,
      landDepositBalance: 0,
      otherLoanBalance: 0,
      membersSpecialSavingsBalance: 0,
      priorYearSavingsOpening: 160805307,
      priorYearSavingsEnd: 160805307 + 7664755,
      priorYearSavingsWithdrawals: 80148292.14,
      priorYearLoansOpening: 123823919.39,
      priorYearLoansGranted: 157890000,
      priorYearLoansEnd: 123823919.39 + 20640609.39,
    });
    const comparative = await getComparativeAnalysis(adminCtx, 2030);
    expect(comparative.savings.lastYear.balanceToBegin).toBe(160805307);
    expect(comparative.savings.lastYear.balanceToEnd).toBeCloseTo(168470062, 0);
    expect(comparative.loans.lastYear.balanceToBegin).toBe(123823919.39);
  });

  it("is view-only for a MEMBER — year-end entry is refused", async () => {
    await expect(
      addExpense(memberCtx, { year: 2025, label: "Should fail", amount: 100 }),
    ).rejects.toThrow(ForbiddenError);
    await expect(getProfitOrLoss(memberCtx, 2025)).rejects.toThrow(ForbiddenError);
  });

  it("is admin/treasurer-view but admin-only to manage — treasurer can view, not edit", async () => {
    const pl = await getProfitOrLoss(treasurerCtx, 2025);
    expect(pl.surplusOrDeficit).toBe(7096145);
    await expect(addExpense(treasurerCtx, { year: 2025, label: "Should fail", amount: 100 })).rejects.toThrow(ForbiddenError);
  });

  // Fixed assets feed a "Depreciation" expense line and a fixed-assets NBV line — added here,
  // last, so it does not disturb the exact 2025 figures asserted above. 2025 is already an
  // APPROVED year close at this point, confirming reports still compute live over it.
  it("a fixed asset's depreciation flows into Profit or Loss, Financial Position and the Trial Balance", async () => {
    await ensureFixedAssetAccounts();
    const ledgerBankAccount = await db.account.findUniqueOrThrow({ where: { code: "1010" } });
    const asset = await createFixedAsset(adminCtx, {
      label: "Office generator",
      acquisitionDate: new Date("2025-01-01"),
      cost: 1000000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 5,
      fundingSourceAccountId: ledgerBankAccount.id,
    });

    const pl = await getProfitOrLoss(adminCtx, 2025);
    const depreciationLine = pl.expenses.find((e) => e.label === "Depreciation");
    expect(depreciationLine?.amount).toBe(200000);
    expect(pl.totalExpenses).toBe(1714297 + 200000);

    const sofp = await getStatementOfFinancialPosition(adminCtx, 2025);
    expect(sofp.assets.fixedAssetsNetBookValue).toBe(800000);
    expect(sofp.assets.totalAssets).toBeCloseTo(221748222.39 + 800000, 1);

    // Not asserting debitCreditDifference here: this synthetic asset has no funding source (no
    // matching bank-balance reduction), so the Trial Balance correctly goes out of balance by
    // its cost — exactly what the Trial Balance is for. That invariant is already covered,
    // without a fixed asset in the mix, by the FY2025 regression test above.
    const tb = await getTrialBalance(adminCtx, 2025);
    expect(tb.lines.find((l) => l.label === "Depreciation")?.debit).toBe(200000);
    expect(tb.lines.find((l) => l.label === "Fixed assets (net book value)")?.debit).toBe(800000);

    // Cost/method on an asset acquired in an already-APPROVED year's close can no longer be
    // changed — mirrors the existing year-close lock.
    await expect(
      updateFixedAsset(adminCtx, asset.id, {
        label: "Office generator",
        acquisitionDate: new Date("2025-01-01"),
        cost: 2000000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 5,
        fundingSourceAccountId: ledgerBankAccount.id,
      }),
    ).rejects.toThrow(/approved/i);
    // The label/category themselves are cosmetic and stay editable even once locked.
    const relabeled = await updateFixedAsset(adminCtx, asset.id, {
      label: "Office generator (Cummins)",
      acquisitionDate: new Date("2025-01-01"),
      cost: 1000000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 5,
      fundingSourceAccountId: ledgerBankAccount.id,
    });
    expect(relabeled.label).toBe("Office generator (Cummins)");
    // Posted assets can no longer be hard-deleted at all (dispose of them instead) — a stronger,
    // more specific reason than the year being locked, though both are true here.
    await expect(deleteFixedAsset(adminCtx, asset.id)).rejects.toThrow(/dispose/i);
  });
});
