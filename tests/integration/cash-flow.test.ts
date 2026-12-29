import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { createLoan } from "@/lib/services/loans";
import {
  saveYearClose,
  createBankAccount,
  setBankAccountBalance,
  getCashFlowStatement,
} from "@/lib/services/financials";
import { createFixedAsset } from "@/lib/services/fixedAssets";
import { ensureFixedAssetAccounts } from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

// A year range not used by any other integration test (financials.test.ts: 2025/2030;
// ledger.test.ts: 2070; fixedAssets-gl.test.ts: 2073) — avoids shared-database collisions.
const PRIOR_YEAR = 2079;
const YEAR = 2080;
const EMPTY_PRIOR_YEAR = 2090; // used only for the "no opening balance recorded" edge case

describe("Cash Flow Statement", () => {
  let adminCtx: Ctx;
  let memberId: string;
  let bankAccountLedgerId: string; // ledger Account (chart of accounts), for the fixed asset's funding source

  beforeAll(async () => {
    await db.$transaction([
      db.dividendClaim.deleteMany(),
      db.dividendAllocation.deleteMany(),
      db.surplusDeclaration.deleteMany({ where: { year: { in: [PRIOR_YEAR, YEAR] } } }),
      db.fixedAsset.deleteMany(),
      db.bankAccountBalance.deleteMany(),
      db.bankAccount.deleteMany(),
      db.financialYearClose.deleteMany({ where: { year: { in: [PRIOR_YEAR, YEAR, EMPTY_PRIOR_YEAR] } } }),
      db.paymentClaim.deleteMany(),
      db.loanRepayment.deleteMany(),
      db.productRepayment.deleteMany(),
      db.loan.deleteMany(),
      db.productSale.deleteMany(),
      db.contribution.deleteMany(),
      db.auditLog.deleteMany(),
      db.user.deleteMany(),
      db.member.deleteMany(),
    ]);

    const admin = await createUser({ email: "cf-admin@test.local", password: "Password123!", name: "CF Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    const member = await createMember(adminCtx, {
      firstName: "CashFlow",
      lastName: "Member",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01", // real past date — loan eligibility checks tenure against wall-clock now, not PRIOR_YEAR
      monthlyContribution: 5000,
      openingSavingsBalance: 100000,
    });
    memberId = member.id;

    // One contribution, made this year only — the "increase in members' ordinary savings" line.
    await db.contribution.create({ data: { memberId, month: new Date(`${YEAR}-06-15`), amount: 20000 } });

    // A loan whose balance falls from 180,000 (prior year-end) to 150,000 (this year-end) — a net
    // decrease in loans to members, i.e. a cash INFLOW (more repaid than lent this year).
    const loan = await createLoan(adminCtx, {
      memberId,
      loanAmount: 180000,
      interestRate: 0,
      durationMonths: 24,
      repaymentType: "FLAT",
      startMonth: `${PRIOR_YEAR}-01-01`,
    });
    await db.loanRepayment.create({
      data: { loanId: loan.id, month: new Date(`${PRIOR_YEAR}-06-15`), amount: 0, principal: 0, interest: 0, balanceAfter: 180000, source: "MANUAL" },
    });
    await db.loanRepayment.create({
      data: { loanId: loan.id, month: new Date(`${YEAR}-06-15`), amount: 0, principal: 0, interest: 0, balanceAfter: 150000, source: "MANUAL" },
    });

    // Bank balances: prior year 200,000, this year 135,000 — chosen so the statement's own
    // reconciliation (see the first test below) comes out to exactly zero.
    await createBankAccount(adminCtx, "CF Bank");
    const bankAccount = await db.bankAccount.findFirstOrThrow({ where: { name: "CF Bank" } });
    await setBankAccountBalance(adminCtx, { bankAccountId: bankAccount.id, year: PRIOR_YEAR, balance: 200000 });
    await setBankAccountBalance(adminCtx, { bankAccountId: bankAccount.id, year: YEAR, balance: 135000 });

    // Year-end closes: special savings and land deposit both move between the two years (the
    // financing-activity lines); trade/land debtors deliberately held at zero in both years to
    // keep the operating section's working-capital math simple.
    await saveYearClose(adminCtx, {
      year: PRIOR_YEAR,
      salesOfCommodities: 0,
      purchasesOfCommodities: 0,
      closingStock: 0,
      landLoanBalance: 0,
      landInterestIncome: 0,
      landDepositBalance: 10000,
      otherLoanBalance: 0,
      membersSpecialSavingsBalance: 50000,
    });
    await saveYearClose(adminCtx, {
      year: YEAR,
      salesOfCommodities: 0,
      purchasesOfCommodities: 0,
      closingStock: 0,
      landLoanBalance: 0,
      landInterestIncome: 0,
      landDepositBalance: 10000,
      otherLoanBalance: 0,
      membersSpecialSavingsBalance: 70000,
    });

    // A fixed asset acquired this year: cost 120,000, straight-line over 4 years, so a full
    // year's depreciation (30,000) is charged — the investing outflow and the non-cash add-back.
    await ensureFixedAssetAccounts();
    bankAccountLedgerId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
    await createFixedAsset(adminCtx, {
      label: "CF test asset",
      acquisitionDate: new Date(`${YEAR}-01-01`),
      cost: 120000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 4,
      fundingSourceAccountId: bankAccountLedgerId,
    });

    // A dividend of 15,000 paid out this year — the financing outflow. Created directly (not via
    // declareOrRecomputeDraft/approveDeclaration) since only DividendClaim.status/paymentDate and
    // DividendAllocation.totalDividend feed the Cash Flow Statement; the rest of the declaration's
    // own lifecycle is covered elsewhere.
    const declaration = await db.surplusDeclaration.create({
      data: {
        year: YEAR,
        declaredSurplus: 0,
        reserveFundRate: 0,
        educationFundRate: 0,
        dividendRate: 0,
        honorariumRate: 0,
        meetingExpensesRate: 0,
        reserveFundAmount: 0,
        educationFundAmount: 0,
        dividendAmount: 15000,
        honorariumAmount: 0,
        meetingExpensesAmount: 0,
        status: "APPROVED",
        declaredById: adminCtx.userId,
        approvedById: adminCtx.userId,
      },
    });
    const allocation = await db.dividendAllocation.create({ data: { declarationId: declaration.id, memberId, totalDividend: 15000 } });
    await db.dividendClaim.create({
      data: { declarationId: declaration.id, memberId, status: "PAID", paymentDate: new Date(`${YEAR}-06-20`) },
    });
    void allocation;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("computes every section's lines from the seeded data and reconciles to the real bank-balance movement", async () => {
    const cf = await getCashFlowStatement(adminCtx, YEAR);

    expect(cf.operating.depreciationAddBack).toBe(30000);
    expect(cf.operating.surplusOrDeficit).toBe(-30000); // no income this year, only the depreciation expense
    expect(cf.operating.increaseInLoansToMembers).toBe(-30000); // 150,000 - 180,000
    expect(cf.operating.increaseInTradeDebtors).toBe(0);
    expect(cf.operating.increaseInLandDebtors).toBe(0);
    expect(cf.operating.increaseInMembersOrdinarySavings).toBe(20000);
    expect(cf.operating.netCashFromOperating).toBe(50000);

    expect(cf.investing.fixedAssetAcquisitions).toBe(-120000);
    expect(cf.investing.fixedAssetDisposalProceeds).toBe(0);
    expect(cf.investing.netCashFromInvesting).toBe(-120000);

    expect(cf.financing.dividendsPaid).toBe(-15000);
    expect(cf.financing.increaseInMembersSpecialSavings).toBe(20000);
    expect(cf.financing.increaseInLandDeposit).toBe(0);
    expect(cf.financing.netCashFromFinancing).toBe(5000);

    expect(cf.netIncreaseInCash).toBe(-65000);
    expect(cf.cashAtStart).toBe(200000);
    expect(cf.cashAtEnd).toBe(135000);
    expect(cf.check).toBe(0);
  });

  it("flags a missing prior-year bank balance instead of treating it as zero", async () => {
    const cf = await getCashFlowStatement(adminCtx, EMPTY_PRIOR_YEAR);
    expect(cf.cashAtStart).toBeNull();
    expect(cf.check).toBeNull();
  });

  it("is refused for a role without reports.view", async () => {
    const memberUser = await createUser({ email: "cf-member@test.local", password: "Password123!", name: "CF Member", role: "MEMBER", memberId });
    const memberUserCtx: Ctx = { userId: memberUser.id, role: "MEMBER", name: memberUser.name, email: memberUser.email, memberId };
    await expect(getCashFlowStatement(memberUserCtx, YEAR)).rejects.toThrow(ForbiddenError);
  });
});
