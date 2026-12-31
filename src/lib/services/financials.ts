import { db } from "@/lib/db";
import { num, round2, sum } from "@/lib/money";
import { logAudit } from "./auditLog";
import { getSettings } from "./settings";
import { getFixedAssetsAsOf, getFixedAssetCashActivity } from "./fixedAssets";
import { postJournalEntry, ensureFixedAssetAccounts, ACCUMULATED_DEPRECIATION_CODE, DEPRECIATION_EXPENSE_CODE } from "./ledger";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "reports.view")) throw new ForbiddenError("reports.view");
}

function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "dividend.manage")) throw new ForbiddenError("dividend.manage");
}

function orgScope(ctx: Ctx | undefined): { organizationId: string } | Record<string, never> {
  return ctx?.organizationId ? { organizationId: ctx.organizationId } : {};
}

function yearBounds(year: number): { start: Date; end: Date } {
  return { start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year, 11, 31)) };
}

// -------------------------------------------------------------------------------------------
// Expenses — a real growing list of named year-end expense lines (union dues, bank charges,
// etc.), entered manually since coopms has no expense-tracking workflow of its own yet.
// -------------------------------------------------------------------------------------------

export async function listExpenses(ctx: Ctx, year: number) {
  requireView(ctx);
  return db.expense.findMany({ where: { year, ...orgScope(ctx) }, orderBy: { createdAt: "asc" } });
}

export async function addExpense(ctx: Ctx, input: { year: number; label: string; amount: number }) {
  requireManage(ctx);
  if (!input.label.trim()) throw new Error("Expense label is required.");
  if (!(input.amount > 0)) throw new Error("Expense amount must be greater than zero.");
  const expense = await db.expense.create({
    data: { year: input.year, label: input.label.trim(), amount: round2(input.amount), recordedById: ctx.userId, ...orgScope(ctx) },
  });
  await logAudit(ctx, { action: "EXPENSE_RECORDED", entityType: "Expense", entityId: expense.id, after: expense });
  return expense;
}

export async function deleteExpense(ctx: Ctx, id: string) {
  requireManage(ctx);
  const expense = await db.expense.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  await db.expense.delete({ where: { id, ...orgScope(ctx) } });
  await logAudit(ctx, { action: "EXPENSE_DELETED", entityType: "Expense", entityId: id, before: expense });
}

// -------------------------------------------------------------------------------------------
// Bank accounts — the cooperative's own cash position, a small reference table (like
// LoanProduct) plus one manually-entered balance per account per fiscal year.
// -------------------------------------------------------------------------------------------

export async function listBankAccounts(ctx: Ctx) {
  requireView(ctx);
  return db.bankAccount.findMany({ where: { ...orgScope(ctx) }, orderBy: { name: "asc" } });
}

export async function createBankAccount(ctx: Ctx, name: string) {
  requireManage(ctx);
  if (!name.trim()) throw new Error("Bank account name is required.");
  const account = await db.bankAccount.create({ data: { name: name.trim(), ...orgScope(ctx) } });
  await logAudit(ctx, { action: "BANK_ACCOUNT_CREATED", entityType: "BankAccount", entityId: account.id, after: account });
  return account;
}

export async function setBankAccountActive(ctx: Ctx, id: string, isActive: boolean) {
  requireManage(ctx);
  const account = await db.bankAccount.update({ where: { id, ...orgScope(ctx) }, data: { isActive } });
  await logAudit(ctx, {
    action: isActive ? "BANK_ACCOUNT_ACTIVATED" : "BANK_ACCOUNT_DEACTIVATED",
    entityType: "BankAccount",
    entityId: id,
    after: account,
  });
  return account;
}

export interface BankBalanceRow {
  bankAccountId: string;
  name: string;
  balance: number;
}

export async function getBankBalances(ctx: Ctx, year: number): Promise<BankBalanceRow[]> {
  requireView(ctx);
  const accounts = await db.bankAccount.findMany({
    where: { isActive: true, ...orgScope(ctx) },
    include: { balances: { where: { year, ...orgScope(ctx) } } },
    orderBy: { name: "asc" },
  });
  return accounts.map((a) => ({ bankAccountId: a.id, name: a.name, balance: num(a.balances[0]?.balance) }));
}

export async function setBankAccountBalance(ctx: Ctx, input: { bankAccountId: string; year: number; balance: number }) {
  requireManage(ctx);
  if (input.balance < 0) throw new Error("Bank balance cannot be negative.");
  const row = await db.bankAccountBalance.upsert({
    where: { bankAccountId_year: { bankAccountId: input.bankAccountId, year: input.year }, ...orgScope(ctx) },
    create: { bankAccountId: input.bankAccountId, year: input.year, balance: round2(input.balance), recordedById: ctx.userId, ...orgScope(ctx) },
    update: { balance: round2(input.balance), recordedById: ctx.userId },
  });
  await logAudit(ctx, { action: "BANK_BALANCE_RECORDED", entityType: "BankAccountBalance", entityId: row.id, after: row });
  return row;
}

// -------------------------------------------------------------------------------------------
// Financial Year Close — the handful of manually-entered figures with no live source anywhere
// in coopms (a wholesale trading operation distinct from member credit sales; a "land"
// sub-scheme, an "ex" loan balance and a members' special-savings balance that HALOGEN's own
// accountant tracks only as lump totals, with no per-member breakdown even in their records).
// -------------------------------------------------------------------------------------------

export interface YearCloseInput {
  year: number;
  salesOfCommodities: number;
  purchasesOfCommodities: number;
  closingStock: number;
  landLoanBalance: number;
  landInterestIncome: number;
  landDepositBalance: number;
  otherLoanBalance: number;
  membersSpecialSavingsBalance: number;
  priorYearSavingsOpening?: number | null;
  priorYearSavingsEnd?: number | null;
  priorYearSavingsWithdrawals?: number | null;
  priorYearLoansOpening?: number | null;
  priorYearLoansGranted?: number | null;
  priorYearLoansEnd?: number | null;
}

export async function getYearClose(ctx: Ctx, year: number) {
  requireView(ctx);
  return db.financialYearClose.findFirst({ where: { year, ...orgScope(ctx) } });
}

export async function listYearCloses(ctx: Ctx) {
  requireView(ctx);
  return db.financialYearClose.findMany({ where: { ...orgScope(ctx) }, orderBy: { year: "desc" } });
}

const OPTIONAL_PRIOR_YEAR_FIELDS = [
  "priorYearSavingsOpening",
  "priorYearSavingsEnd",
  "priorYearSavingsWithdrawals",
  "priorYearLoansOpening",
  "priorYearLoansGranted",
  "priorYearLoansEnd",
] as const;

export async function saveYearClose(ctx: Ctx, input: YearCloseInput) {
  requireManage(ctx);
  if (!Number.isInteger(input.year) || input.year < 2000 || input.year > 2100) {
    throw new Error("Enter a valid financial year.");
  }
  const existing = await db.financialYearClose.findFirst({ where: { year: input.year, ...orgScope(ctx) } });
  if (existing?.status === "APPROVED") {
    throw new Error(`${input.year}'s financial year close is already approved and locked.`);
  }
  for (const label of [
    "salesOfCommodities",
    "purchasesOfCommodities",
    "closingStock",
    "landLoanBalance",
    "landInterestIncome",
    "landDepositBalance",
    "otherLoanBalance",
    "membersSpecialSavingsBalance",
  ] as const) {
    if (input[label] < 0) throw new Error(`${label} cannot be negative.`);
  }

  const data = {
    salesOfCommodities: round2(input.salesOfCommodities),
    purchasesOfCommodities: round2(input.purchasesOfCommodities),
    closingStock: round2(input.closingStock),
    landLoanBalance: round2(input.landLoanBalance),
    landInterestIncome: round2(input.landInterestIncome),
    landDepositBalance: round2(input.landDepositBalance),
    otherLoanBalance: round2(input.otherLoanBalance),
    membersSpecialSavingsBalance: round2(input.membersSpecialSavingsBalance),
    ...Object.fromEntries(
      OPTIONAL_PRIOR_YEAR_FIELDS.map((f) => [f, input[f] != null ? round2(input[f]!) : null]),
    ),
    closedById: ctx.userId,
  };

  // Can't use a true upsert here: Prisma's generated compound-unique selector for
  // (organizationId, year) requires a non-null organizationId, which an unscoped ctx doesn't
  // have (see the Member.membershipNumber schema comment). `existing` was already looked up
  // above via the org-scoped findFirst, so branch on that instead.
  const row = existing
    ? await db.financialYearClose.update({ where: { id: existing.id }, data })
    : await db.financialYearClose.create({ data: { year: input.year, ...data, ...orgScope(ctx) } });

  await logAudit(ctx, {
    action: existing ? "YEAR_CLOSE_UPDATED" : "YEAR_CLOSE_CREATED",
    entityType: "FinancialYearClose",
    entityId: row.id,
    before: existing ?? undefined,
    after: row,
  });
  return row;
}

export async function approveYearClose(ctx: Ctx, year: number) {
  requireManage(ctx);
  const existing = await db.financialYearClose.findFirstOrThrow({ where: { year, ...orgScope(ctx) } });
  if (existing.status === "APPROVED") throw new Error("This financial year close is already approved.");

  // Post the year's depreciation charge to the ledger first, as a parallel audit record — same
  // reasoning as FixedAsset acquisition/disposal in fixedAssets.ts. This MUST happen before the
  // close below is marked APPROVED: once it is, `postJournalEntry`'s own lock check would refuse
  // any entry dated in this year, including this one. Guarded by `reference` so a depreciation
  // entry for a given year is never posted twice.
  const depreciationReference = `depreciation-${year}`;
  const alreadyPosted = await db.journalEntry.findFirst({
    where: { reference: depreciationReference, voidedAt: null, ...orgScope(ctx) },
  });
  if (!alreadyPosted) {
    const fixedAssets = await getFixedAssetsAsOf(ctx, year);
    if (fixedAssets.totalDepreciationChargeThisYear > 0) {
      await ensureFixedAssetAccounts(undefined, ctx);
      const [depreciationExpense, accumulatedDepreciation] = await Promise.all([
        db.account.findFirstOrThrow({ where: { code: DEPRECIATION_EXPENSE_CODE, ...orgScope(ctx) } }),
        db.account.findFirstOrThrow({ where: { code: ACCUMULATED_DEPRECIATION_CODE, ...orgScope(ctx) } }),
      ]);
      await postJournalEntry(ctx, {
        entryDate: new Date(Date.UTC(year, 11, 31)),
        reference: depreciationReference,
        memo: `Depreciation charge for ${year}`,
        lines: [
          { accountId: depreciationExpense.id, debit: fixedAssets.totalDepreciationChargeThisYear, credit: 0 },
          { accountId: accumulatedDepreciation.id, debit: 0, credit: fixedAssets.totalDepreciationChargeThisYear },
        ],
      });
    }
  }

  const row = await db.financialYearClose.update({
    where: { id: existing.id },
    data: { status: "APPROVED", closedById: ctx.userId, closedAt: new Date() },
  });
  await logAudit(ctx, {
    action: "YEAR_CLOSE_APPROVED",
    entityType: "FinancialYearClose",
    entityId: row.id,
    before: { status: existing.status },
    after: { status: "APPROVED" },
  });

  return row;
}

// -------------------------------------------------------------------------------------------
// Point-in-time helpers — every figure below is "as at 31 December of `year`", reconstructed
// from stored transaction history, never today's live totals (a close prepared long after the
// fact must still show that year's own position).
// -------------------------------------------------------------------------------------------

/** A loan's (or sale's) combined principal+interest+penalty balance as at `cutoff`: the last
 * repayment's balanceAfter on or before that date, or the full initial obligation if the loan
 * had started by then with no repayments yet, or 0 if it hadn't started. */
async function outstandingLoanBalanceAsOf(cutoff: Date, ctx?: Ctx): Promise<number> {
  const loans = await db.loan.findMany({
    where: { status: { notIn: ["PENDING", "REJECTED"] }, ...orgScope(ctx) },
    select: {
      startMonth: true,
      totalRepayment: true,
      repayments: { where: { month: { lte: cutoff } }, orderBy: { month: "desc" }, take: 1, select: { balanceAfter: true } },
    },
  });
  return round2(
    sum(
      loans.map((l) => {
        if (l.startMonth > cutoff) return 0;
        return l.repayments[0] ? num(l.repayments[0].balanceAfter) : num(l.totalRepayment);
      }),
    ),
  );
}

async function outstandingSalesBalanceAsOf(cutoff: Date, ctx?: Ctx): Promise<number> {
  const sales = await db.productSale.findMany({
    where: { status: { notIn: ["PENDING", "REJECTED"] }, ...orgScope(ctx) },
    select: {
      startMonth: true,
      totalRepayment: true,
      repayments: { where: { month: { lte: cutoff } }, orderBy: { month: "desc" }, take: 1, select: { balanceAfter: true } },
    },
  });
  return round2(
    sum(
      sales.map((s) => {
        if (s.startMonth > cutoff) return 0;
        return s.repayments[0] ? num(s.repayments[0].balanceAfter) : num(s.totalRepayment);
      }),
    ),
  );
}

async function savingsAsOf(cutoff: Date, ctx?: Ctx): Promise<number> {
  const [members, contributions] = await Promise.all([
    db.member.aggregate({ _sum: { openingSavingsBalance: true }, where: { ...orgScope(ctx) } }),
    db.contribution.aggregate({ _sum: { amount: true }, where: { month: { lte: cutoff }, ...orgScope(ctx) } }),
  ]);
  return round2(num(members._sum.openingSavingsBalance) + num(contributions._sum.amount));
}

async function savingsDuring(start: Date, end: Date, ctx?: Ctx): Promise<number> {
  const result = await db.contribution.aggregate({
    _sum: { amount: true },
    where: { month: { gte: start, lte: end }, ...orgScope(ctx) },
  });
  return round2(num(result._sum.amount));
}

async function loansGrantedDuring(start: Date, end: Date, ctx?: Ctx): Promise<number> {
  const result = await db.loan.aggregate({
    _sum: { loanAmount: true },
    where: { status: { notIn: ["PENDING", "REJECTED"] }, startMonth: { gte: start, lte: end }, ...orgScope(ctx) },
  });
  return round2(num(result._sum.loanAmount));
}

async function loanPrincipalRepaidDuring(start: Date, end: Date, ctx?: Ctx): Promise<number> {
  const result = await db.loanRepayment.aggregate({
    _sum: { principal: true },
    where: { month: { gte: start, lte: end }, ...orgScope(ctx) },
  });
  return round2(num(result._sum.principal));
}

async function loanInterestDuring(start: Date, end: Date, ctx?: Ctx): Promise<number> {
  const result = await db.loanRepayment.aggregate({
    _sum: { interest: true },
    where: { month: { gte: start, lte: end }, ...orgScope(ctx) },
  });
  return round2(num(result._sum.interest));
}

/** Cash actually paid out in dividends within [start, end]. DividendClaim has no amount of its
 * own — the per-member figure lives on the sibling DividendAllocation (declarationId+memberId),
 * so this joins PAID claims paid in the period to their allocation's totalDividend. */
async function dividendsPaidDuring(start: Date, end: Date, ctx?: Ctx): Promise<number> {
  const claims = await db.dividendClaim.findMany({
    where: { status: "PAID", paymentDate: { gte: start, lte: end }, ...orgScope(ctx) },
    select: { declarationId: true, memberId: true },
  });
  if (claims.length === 0) return 0;
  const allocations = await db.dividendAllocation.findMany({
    where: { OR: claims.map((c) => ({ declarationId: c.declarationId, memberId: c.memberId })), ...orgScope(ctx) },
    select: { totalDividend: true },
  });
  return round2(sum(allocations.map((a) => num(a.totalDividend))));
}

// -------------------------------------------------------------------------------------------
// Trading Account
// -------------------------------------------------------------------------------------------

export interface TradingAccount {
  salesOfCommodities: number;
  purchasesOfCommodities: number;
  closingStock: number;
  costOfSales: number;
  tradingSurplus: number;
}

/** HALOGEN's wholesale buy/sell operation — distinct from ProductSale, which is member
 * installment credit, not wholesale trading. No live source; entirely from the year's close. */
export async function getTradingAccount(ctx: Ctx, year: number): Promise<TradingAccount> {
  requireView(ctx);
  const close = await db.financialYearClose.findFirst({ where: { year, ...orgScope(ctx) } });
  const salesOfCommodities = num(close?.salesOfCommodities);
  const purchasesOfCommodities = num(close?.purchasesOfCommodities);
  const closingStock = num(close?.closingStock);
  const costOfSales = round2(purchasesOfCommodities - closingStock);
  const tradingSurplus = round2(salesOfCommodities - costOfSales);
  return { salesOfCommodities, purchasesOfCommodities, closingStock, costOfSales, tradingSurplus };
}

// -------------------------------------------------------------------------------------------
// Profit or Loss (SCOI)
// -------------------------------------------------------------------------------------------

export interface ProfitOrLoss {
  tradingSurplus: number;
  interestOnLoansNormal: number;
  interestOnLoansLand: number;
  totalIncome: number;
  expenses: { label: string; amount: number }[];
  totalNamedExpenses: number;
  auditSupervisionFee: number;
  totalExpenses: number;
  surplusOrDeficit: number;
}

/**
 * Trading surplus + loan interest (live, this year's posted repayments) + land interest (this
 * year's close) − named expenses − a 1% audit/supervision fee on total income, matching
 * HALOGEN's own statement's own formula exactly. There is deliberately no product-sale-interest
 * income line: HALOGEN's real Trial Balance has none either, so one is not invented here.
 */
export async function getProfitOrLoss(ctx: Ctx, year: number): Promise<ProfitOrLoss> {
  requireView(ctx);
  const { start, end } = yearBounds(year);
  const [trading, close, interestOnLoansNormal, expenseRows, fixedAssets] = await Promise.all([
    getTradingAccount(ctx, year),
    db.financialYearClose.findFirst({ where: { year, ...orgScope(ctx) } }),
    loanInterestDuring(start, end, ctx),
    db.expense.findMany({ where: { year, ...orgScope(ctx) }, orderBy: { createdAt: "asc" } }),
    getFixedAssetsAsOf(ctx, year),
  ]);
  const interestOnLoansLand = num(close?.landInterestIncome);
  const totalIncome = round2(trading.tradingSurplus + interestOnLoansNormal + interestOnLoansLand);
  const expenses = expenseRows.map((e) => ({ label: e.label, amount: num(e.amount) }));
  if (fixedAssets.totalDepreciationChargeThisYear > 0) {
    expenses.push({ label: "Depreciation", amount: fixedAssets.totalDepreciationChargeThisYear });
  }
  const totalNamedExpenses = sum(expenses.map((e) => e.amount));
  const auditSupervisionFee = round2(totalIncome * 0.01);
  const totalExpenses = round2(totalNamedExpenses + auditSupervisionFee);
  const surplusOrDeficit = round2(totalIncome - totalExpenses);
  return {
    tradingSurplus: trading.tradingSurplus,
    interestOnLoansNormal,
    interestOnLoansLand,
    totalIncome,
    expenses,
    totalNamedExpenses,
    auditSupervisionFee,
    totalExpenses,
    surplusOrDeficit,
  };
}

// -------------------------------------------------------------------------------------------
// Statement of Financial Position (Balance Sheet)
// -------------------------------------------------------------------------------------------

export interface StatementOfFinancialPosition {
  assets: {
    loanToMembersNormal: number;
    loanToMembersOther: number;
    tradeDebtors: number;
    landDebtors: number;
    bankBalances: BankBalanceRow[];
    fixedAssetsNetBookValue: number;
    totalAssets: number;
  };
  equities: {
    membersOrdinarySavings: number;
    membersSpecialSavings: number;
    landDeposit: number;
    reserveFund: number;
    educationFund: number;
    totalEquities: number;
  };
  liabilities: {
    provisionForAsf: number;
    provisionForDividend: number;
    provisionForHonorarium: number;
    provisionForMeetingExpenses: number;
    totalLiabilities: number;
  };
  /** Assets − (Equities + Liabilities). HALOGEN's own template surfaces this same row and
   * expects it to be zero — shown as computed, never forced to zero. */
  check: number;
}

/**
 * Assumption (documented, not silently handled): last year's declared Dividend/Honorarium/
 * Meeting-expenses provisions are assumed fully paid out by this year's close — HALOGEN's own
 * Trial Balance shows exactly this pattern (each nets to zero the following year) — so this
 * year's provisions are always just this year's own SurplusDeclaration amounts, never a carried
 * balance. If a provision ever goes unpaid for more than a year, this will be wrong until a real
 * payment-status field is added.
 */
export async function getStatementOfFinancialPosition(ctx: Ctx, year: number): Promise<StatementOfFinancialPosition> {
  requireView(ctx);
  const { end } = yearBounds(year);
  const [close, settings, bankBalances, loanToMembersNormal, tradeDebtors, membersOrdinarySavings, declaration, profitOrLoss, priorFunds, fixedAssets] =
    await Promise.all([
      db.financialYearClose.findFirst({ where: { year, ...orgScope(ctx) } }),
      getSettings(),
      getBankBalances(ctx, year),
      outstandingLoanBalanceAsOf(end, ctx),
      outstandingSalesBalanceAsOf(end, ctx),
      savingsAsOf(end, ctx),
      // Only an APPROVED declaration counts here — a DRAFT is freely editable/deletable, and
      // the standing rule is to never show an unposted figure in a financial statement.
      db.surplusDeclaration.findFirst({ where: { year, status: "APPROVED", ...orgScope(ctx) } }),
      getProfitOrLoss(ctx, year),
      db.surplusDeclaration.aggregate({
        _sum: { reserveFundAmount: true, educationFundAmount: true },
        where: { status: "APPROVED", year: { lte: year }, ...orgScope(ctx) },
      }),
      getFixedAssetsAsOf(ctx, year),
    ]);

  const reserveFund = round2(settings.legacyReserveFundOpeningBalance + num(priorFunds._sum.reserveFundAmount));
  const educationFund = round2(settings.legacyEducationFundOpeningBalance + num(priorFunds._sum.educationFundAmount));

  const assets = {
    loanToMembersNormal,
    loanToMembersOther: num(close?.otherLoanBalance),
    tradeDebtors,
    landDebtors: num(close?.landLoanBalance),
    bankBalances,
    fixedAssetsNetBookValue: fixedAssets.totalNetBookValue,
    totalAssets: 0,
  };
  assets.totalAssets = round2(
    assets.loanToMembersNormal +
      assets.loanToMembersOther +
      assets.tradeDebtors +
      assets.landDebtors +
      assets.fixedAssetsNetBookValue +
      sum(bankBalances.map((b) => b.balance)),
  );

  const equities = {
    membersOrdinarySavings,
    membersSpecialSavings: num(close?.membersSpecialSavingsBalance),
    landDeposit: num(close?.landDepositBalance),
    reserveFund,
    educationFund,
    totalEquities: 0,
  };
  equities.totalEquities = round2(
    equities.membersOrdinarySavings + equities.membersSpecialSavings + equities.landDeposit + equities.reserveFund + equities.educationFund,
  );

  const liabilities = {
    provisionForAsf: profitOrLoss.auditSupervisionFee,
    provisionForDividend: declaration ? num(declaration.dividendAmount) : 0,
    provisionForHonorarium: declaration ? num(declaration.honorariumAmount) : 0,
    provisionForMeetingExpenses: declaration ? num(declaration.meetingExpensesAmount) : 0,
    totalLiabilities: 0,
  };
  liabilities.totalLiabilities = round2(
    liabilities.provisionForAsf + liabilities.provisionForDividend + liabilities.provisionForHonorarium + liabilities.provisionForMeetingExpenses,
  );

  const check = round2(assets.totalAssets - (equities.totalEquities + liabilities.totalLiabilities));

  return { assets, equities, liabilities, check };
}

// -------------------------------------------------------------------------------------------
// Comparative Analysis of Members' Statements — Ordinary Savings and Loans only. "Shares" and
// "Investments" are blank/unsupported in HALOGEN's own real template too, so they're omitted
// here rather than fabricated.
// -------------------------------------------------------------------------------------------

export interface ComparativeMovement {
  balanceToBegin: number | null;
  duringYear: number | null;
  lessWithdrawalOrRefund: number | null;
  balanceToEnd: number | null;
  increaseDecrease: number | null;
  percentChange: number | null;
}

export interface ComparativeAnalysis {
  savings: { thisYear: ComparativeMovement; lastYear: ComparativeMovement };
  loans: { thisYear: ComparativeMovement; lastYear: ComparativeMovement };
  ratios: {
    expenseToTradingSales: number | null;
    surplusToTradingSales: number | null;
    loanRefundToLoanGranted: number | null;
    expenseToSurplus: number | null;
  };
}

function movement(begin: number | null, change: number | null, withdrawal: number | null, end: number | null): ComparativeMovement {
  const increaseDecrease = begin != null && end != null ? round2(end - begin) : null;
  const percentChange = increaseDecrease != null && begin ? round2((increaseDecrease / begin) * 100) : null;
  return { balanceToBegin: begin, duringYear: change, lessWithdrawalOrRefund: withdrawal, balanceToEnd: end, increaseDecrease, percentChange };
}

/** This year's own savings/loan movement is fully live. Last year's comes from last year's own
 * FinancialYearClose if one exists in the system (self-healing once a year has been closed
 * once), otherwise from this year's manual override fields — the real bootstrapping case
 * HALOGEN's own template shows (a hardcoded "Last Year" column, because no prior year was ever
 * closed in-app). */
export async function getComparativeAnalysis(ctx: Ctx, year: number): Promise<ComparativeAnalysis> {
  requireView(ctx);
  const { start, end } = yearBounds(year);
  const priorYearEnd = new Date(Date.UTC(year - 1, 11, 31));
  const priorYearStart = new Date(Date.UTC(year - 1, 0, 1));

  const [thisClose, priorClose, savingsBegin, savingsDuringYear, savingsEnd, loansBegin, loansGranted, loansRefunded, loansEnd] =
    await Promise.all([
      db.financialYearClose.findFirst({ where: { year, ...orgScope(ctx) } }),
      db.financialYearClose.findFirst({ where: { year: year - 1, ...orgScope(ctx) } }),
      savingsAsOf(new Date(Date.UTC(year - 1, 11, 31)), ctx),
      savingsDuring(start, end, ctx),
      savingsAsOf(end, ctx),
      outstandingLoanBalanceAsOf(new Date(Date.UTC(year - 1, 11, 31)), ctx),
      loansGrantedDuring(start, end, ctx),
      loanPrincipalRepaidDuring(start, end, ctx),
      outstandingLoanBalanceAsOf(end, ctx),
    ]);

  const savingsThisYear = movement(savingsBegin, savingsDuringYear, null, savingsEnd);
  const loansThisYear = movement(loansBegin, loansGranted, loansRefunded, loansEnd);

  let savingsLastYear: ComparativeMovement;
  let loansLastYear: ComparativeMovement;
  if (priorClose) {
    // A prior year has actually been closed in-app — derive its own movement the same way.
    const [pBegin, pDuring, pEnd, lBegin, lGranted, lRefunded, lEnd] = await Promise.all([
      savingsAsOf(new Date(Date.UTC(year - 2, 11, 31)), ctx),
      savingsDuring(priorYearStart, priorYearEnd, ctx),
      savingsAsOf(priorYearEnd, ctx),
      outstandingLoanBalanceAsOf(new Date(Date.UTC(year - 2, 11, 31)), ctx),
      loansGrantedDuring(priorYearStart, priorYearEnd, ctx),
      loanPrincipalRepaidDuring(priorYearStart, priorYearEnd, ctx),
      outstandingLoanBalanceAsOf(priorYearEnd, ctx),
    ]);
    savingsLastYear = movement(pBegin, pDuring, null, pEnd);
    loansLastYear = movement(lBegin, lGranted, lRefunded, lEnd);
  } else {
    savingsLastYear = movement(
      thisClose?.priorYearSavingsOpening != null ? num(thisClose.priorYearSavingsOpening) : null,
      null,
      thisClose?.priorYearSavingsWithdrawals != null ? num(thisClose.priorYearSavingsWithdrawals) : null,
      thisClose?.priorYearSavingsEnd != null ? num(thisClose.priorYearSavingsEnd) : null,
    );
    loansLastYear = movement(
      thisClose?.priorYearLoansOpening != null ? num(thisClose.priorYearLoansOpening) : null,
      thisClose?.priorYearLoansGranted != null ? num(thisClose.priorYearLoansGranted) : null,
      null,
      thisClose?.priorYearLoansEnd != null ? num(thisClose.priorYearLoansEnd) : null,
    );
  }

  const [thisPL, thisTrading] = await Promise.all([getProfitOrLoss(ctx, year), getTradingAccount(ctx, year)]);
  const ratios = {
    expenseToTradingSales: thisTrading.salesOfCommodities ? round2((thisPL.totalExpenses / thisTrading.salesOfCommodities) * 100) : null,
    surplusToTradingSales: thisTrading.salesOfCommodities ? round2((thisPL.surplusOrDeficit / thisTrading.salesOfCommodities) * 100) : null,
    loanRefundToLoanGranted: loansGranted ? round2((loansRefunded / loansGranted) * 100) : null,
    expenseToSurplus: thisPL.surplusOrDeficit ? round2((thisPL.totalExpenses / thisPL.surplusOrDeficit) * 100) : null,
  };

  return {
    savings: { thisYear: savingsThisYear, lastYear: savingsLastYear },
    loans: { thisYear: loansThisYear, lastYear: loansLastYear },
    ratios,
  };
}

// -------------------------------------------------------------------------------------------
// Trial Balance — a presentational re-assembly of the exact same inputs the other three
// statements use, formatted as HALOGEN's own debit/credit ledger, so it can never drift from
// them. Not an independent general ledger (coopms doesn't have one).
// -------------------------------------------------------------------------------------------

export interface TrialBalanceLine {
  label: string;
  debit: number;
  credit: number;
}

export interface TrialBalance {
  lines: TrialBalanceLine[];
  totalDebit: number;
  totalCredit: number;
  /**
   * Unlike a real trial balance, this is NOT expected to be zero: coopms has no general ledger,
   * so this view only re-assembles the income/expense and balance accounts the other three
   * statements already use — it omits every cash-movement entry that would normally make debits
   * equal credits by construction. The Statement of Financial Position's own `check` is the real
   * balancing identity; this difference is shown for transparency only.
   */
  debitCreditDifference: number;
}

export async function getTrialBalance(ctx: Ctx, year: number): Promise<TrialBalance> {
  requireView(ctx);
  const [trading, pl, sofp, settings, openingFunds] = await Promise.all([
    getTradingAccount(ctx, year),
    getProfitOrLoss(ctx, year),
    getStatementOfFinancialPosition(ctx, year),
    getSettings(),
    db.surplusDeclaration.aggregate({
      _sum: { reserveFundAmount: true, educationFundAmount: true },
      where: { status: "APPROVED", year: { lt: year }, ...orgScope(ctx) },
    }),
  ]);
  // "At start" means before this year's own appropriation — strictly prior years only, unlike
  // the SOFP's closing balance (which includes this year's).
  const reserveFundAtStart = round2(settings.legacyReserveFundOpeningBalance + num(openingFunds._sum.reserveFundAmount));
  const educationFundAtStart = round2(settings.legacyEducationFundOpeningBalance + num(openingFunds._sum.educationFundAmount));

  const lines: TrialBalanceLine[] = [
    { label: "Sales of commodities", debit: 0, credit: trading.salesOfCommodities },
    { label: "Purchases of commodities", debit: trading.purchasesOfCommodities, credit: 0 },
    { label: "Interest on loans- normal", debit: 0, credit: pl.interestOnLoansNormal },
    { label: "Interest on loans- land", debit: 0, credit: pl.interestOnLoansLand },
    ...pl.expenses.map((e) => ({ label: e.label, debit: e.amount, credit: 0 })),
    { label: "Loan to members- normal", debit: sofp.assets.loanToMembersNormal, credit: 0 },
    { label: "Loan to members- other", debit: sofp.assets.loanToMembersOther, credit: 0 },
    { label: "Trade debtors", debit: sofp.assets.tradeDebtors, credit: 0 },
    { label: "Land debtors", debit: sofp.assets.landDebtors, credit: 0 },
    ...(sofp.assets.fixedAssetsNetBookValue > 0
      ? [{ label: "Fixed assets (net book value)", debit: sofp.assets.fixedAssetsNetBookValue, credit: 0 }]
      : []),
    ...sofp.assets.bankBalances.map((b) => ({ label: `Bank balance- ${b.name}`, debit: b.balance, credit: 0 })),
    { label: "Members' ordinary savings", debit: 0, credit: sofp.equities.membersOrdinarySavings },
    { label: "Members' special savings", debit: 0, credit: sofp.equities.membersSpecialSavings },
    { label: "Land deposit", debit: 0, credit: sofp.equities.landDeposit },
    { label: "Reserve fund at start", debit: 0, credit: reserveFundAtStart },
    { label: "Education fund at start", debit: 0, credit: educationFundAtStart },
  ];

  const totalDebit = sum(lines.map((l) => l.debit));
  const totalCredit = sum(lines.map((l) => l.credit));
  return { lines, totalDebit, totalCredit, debitCreditDifference: round2(totalDebit - totalCredit) };
}

// -------------------------------------------------------------------------------------------
// Cash Flow Statement — indirect method. coopms has no transactional cash ledger (bank balances
// are a manually-entered lump figure per year, see getBankBalances above), so this statement
// EXPLAINS the already-known opening-to-closing bank balance movement via surplus/deficit,
// non-cash add-backs and balance-sheet deltas; it never re-derives or verifies that movement
// independently. `check` is shown, never forced to zero — same spirit as the Trial Balance's
// debitCreditDifference. Loans/savings sit under Operating (the cooperative's core trading
// activity, same framing as getComparativeAnalysis); fixed assets under Investing; dividends,
// special savings and the land deposit under Financing.
// -------------------------------------------------------------------------------------------

export interface CashFlowStatement {
  operating: {
    surplusOrDeficit: number;
    depreciationAddBack: number;
    increaseInLoansToMembers: number;
    increaseInTradeDebtors: number;
    increaseInLandDebtors: number;
    increaseInMembersOrdinarySavings: number;
    netCashFromOperating: number;
  };
  investing: {
    fixedAssetAcquisitions: number;
    fixedAssetDisposalProceeds: number;
    netCashFromInvesting: number;
  };
  financing: {
    dividendsPaid: number;
    increaseInMembersSpecialSavings: number;
    increaseInLandDeposit: number;
    netCashFromFinancing: number;
  };
  netIncreaseInCash: number;
  /** null when year-1 has no recorded bank balance at all — a real "zero" is indistinguishable
   * from "never entered" otherwise, so the UI must say so rather than show a misleading 0. */
  cashAtStart: number | null;
  cashAtEnd: number;
  check: number | null;
}

export async function getCashFlowStatement(ctx: Ctx, year: number): Promise<CashFlowStatement> {
  requireView(ctx);
  const { start, end } = yearBounds(year);

  const [pl, sofpThis, sofpLast, fixedAssets, fixedAssetCash, dividendsPaid, bankBalancesThis, bankBalancesLast, bankRowsLast] =
    await Promise.all([
      getProfitOrLoss(ctx, year),
      getStatementOfFinancialPosition(ctx, year),
      getStatementOfFinancialPosition(ctx, year - 1),
      getFixedAssetsAsOf(ctx, year),
      getFixedAssetCashActivity(ctx, year),
      dividendsPaidDuring(start, end, ctx),
      getBankBalances(ctx, year),
      getBankBalances(ctx, year - 1),
      db.bankAccountBalance.findFirst({ where: { year: year - 1, ...orgScope(ctx) } }),
    ]);

  const loansThis = sofpThis.assets.loanToMembersNormal + sofpThis.assets.loanToMembersOther;
  const loansLast = sofpLast.assets.loanToMembersNormal + sofpLast.assets.loanToMembersOther;

  const operating = {
    surplusOrDeficit: pl.surplusOrDeficit,
    depreciationAddBack: fixedAssets.totalDepreciationChargeThisYear,
    increaseInLoansToMembers: round2(loansThis - loansLast),
    increaseInTradeDebtors: round2(sofpThis.assets.tradeDebtors - sofpLast.assets.tradeDebtors),
    increaseInLandDebtors: round2(sofpThis.assets.landDebtors - sofpLast.assets.landDebtors),
    increaseInMembersOrdinarySavings: round2(sofpThis.equities.membersOrdinarySavings - sofpLast.equities.membersOrdinarySavings),
    netCashFromOperating: 0,
  };
  operating.netCashFromOperating = round2(
    operating.surplusOrDeficit +
      operating.depreciationAddBack -
      operating.increaseInLoansToMembers -
      operating.increaseInTradeDebtors -
      operating.increaseInLandDebtors +
      operating.increaseInMembersOrdinarySavings,
  );

  const investing = {
    fixedAssetAcquisitions: -fixedAssetCash.acquisitionsCost,
    fixedAssetDisposalProceeds: fixedAssetCash.disposalProceeds,
    netCashFromInvesting: round2(-fixedAssetCash.acquisitionsCost + fixedAssetCash.disposalProceeds),
  };

  const financing = {
    dividendsPaid: -dividendsPaid,
    increaseInMembersSpecialSavings: round2(sofpThis.equities.membersSpecialSavings - sofpLast.equities.membersSpecialSavings),
    increaseInLandDeposit: round2(sofpThis.equities.landDeposit - sofpLast.equities.landDeposit),
    netCashFromFinancing: 0,
  };
  financing.netCashFromFinancing = round2(
    financing.dividendsPaid + financing.increaseInMembersSpecialSavings + financing.increaseInLandDeposit,
  );

  const netIncreaseInCash = round2(operating.netCashFromOperating + investing.netCashFromInvesting + financing.netCashFromFinancing);
  const cashAtEnd = round2(sum(bankBalancesThis.map((b) => b.balance)));
  const cashAtStart = bankRowsLast ? round2(sum(bankBalancesLast.map((b) => b.balance))) : null;
  const check = cashAtStart != null ? round2(cashAtEnd - cashAtStart - netIncreaseInCash) : null;

  return { operating, investing, financing, netIncreaseInCash, cashAtStart, cashAtEnd, check };
}
