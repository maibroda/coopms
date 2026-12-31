import { db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { RepaymentType } from "@/lib/calc";
import type { DividendDistributionMethod } from "@prisma/client";

function requireSettingsManage(ctx: Ctx) {
  if (!can(ctx.role, "settings.manage")) throw new ForbiddenError("settings.manage");
}

function orgScope(ctx: Ctx | undefined): { organizationId: string } | Record<string, never> {
  return ctx?.organizationId ? { organizationId: ctx.organizationId } : {};
}

export interface Settings {
  id: string;
  orgName: string;
  logoUrl: string | null;
  currencySymbol: string;
  loanEligibilityMultiplier: number;
  productSalesOpen: boolean;
  reserveFundRate: number;
  educationFundRate: number;
  dividendRate: number;
  honorariumRate: number;
  meetingExpensesRate: number;
  dividendSavingsRatio: number;
  dividendRepaymentRatio: number;
  legacyReserveFundOpeningBalance: number;
  legacyEducationFundOpeningBalance: number;
  dividendDistributionMethod: DividendDistributionMethod;
}

/**
 * There is exactly one settings row. Fetched by "the only row that exists" rather than a fixed
 * id, and created with defaults on first read if the table is still empty.
 */
export async function getSettings(ctx?: Ctx): Promise<Settings> {
  const existing = await db.cooperativeSettings.findFirst({ where: { ...orgScope(ctx) } });
  const row = existing ?? (await db.cooperativeSettings.create({ data: { ...orgScope(ctx) } }));
  return {
    id: row.id,
    orgName: row.orgName,
    logoUrl: row.logoUrl,
    currencySymbol: row.currencySymbol,
    loanEligibilityMultiplier: num(row.loanEligibilityMultiplier),
    productSalesOpen: row.productSalesOpen,
    reserveFundRate: num(row.reserveFundRate),
    educationFundRate: num(row.educationFundRate),
    dividendRate: num(row.dividendRate),
    honorariumRate: num(row.honorariumRate),
    meetingExpensesRate: num(row.meetingExpensesRate),
    dividendSavingsRatio: num(row.dividendSavingsRatio),
    dividendRepaymentRatio: num(row.dividendRepaymentRatio),
    legacyReserveFundOpeningBalance: num(row.legacyReserveFundOpeningBalance),
    legacyEducationFundOpeningBalance: num(row.legacyEducationFundOpeningBalance),
    dividendDistributionMethod: row.dividendDistributionMethod,
  };
}

/** Cached per server process — settings change rarely, so a short-lived in-memory cache avoids
 * hitting the DB on every eligibility check. Keyed by organizationId (not a single shared slot)
 * so that once more than one org calls this with a real ctx, one org's settings can never be
 * served to another — today there's still only one Organization row in practice, but caching by
 * org from the start costs nothing and avoids a latent cross-tenant staleness bug later. */
const cached = new Map<string, { value: Settings; at: number }>();
const CACHE_MS = 30_000;

export async function getCachedSettings(ctx?: Ctx): Promise<Settings> {
  const key = ctx?.organizationId ?? "default";
  const hit = cached.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await getSettings(ctx);
  cached.set(key, { value, at: Date.now() });
  return value;
}

export async function updateSettings(
  ctx: Ctx,
  input: { orgName: string; logoUrl?: string | null; currencySymbol: string; loanEligibilityMultiplier: number },
) {
  requireSettingsManage(ctx);
  if (!input.orgName.trim()) throw new Error("Organization name is required.");
  if (!input.currencySymbol.trim()) throw new Error("Currency symbol is required.");
  if (input.loanEligibilityMultiplier <= 0) throw new Error("Eligibility multiplier must be greater than zero.");

  const before = await getSettings(ctx);
  const row = await db.cooperativeSettings.upsert({
    where: { id: before.id, ...orgScope(ctx) },
    create: {
      orgName: input.orgName.trim(),
      logoUrl: input.logoUrl || null,
      currencySymbol: input.currencySymbol.trim(),
      loanEligibilityMultiplier: round2(input.loanEligibilityMultiplier),
      updatedById: ctx.userId,
      ...orgScope(ctx),
    },
    update: {
      orgName: input.orgName.trim(),
      logoUrl: input.logoUrl || null,
      currencySymbol: input.currencySymbol.trim(),
      loanEligibilityMultiplier: round2(input.loanEligibilityMultiplier),
      updatedById: ctx.userId,
    },
  });
  cached.clear(); // invalidate

  await logAudit(ctx, {
    action: "SETTINGS_UPDATED",
    entityType: "CooperativeSettings",
    entityId: row.id,
    before,
    after: { orgName: row.orgName, currencySymbol: row.currencySymbol, loanEligibilityMultiplier: num(row.loanEligibilityMultiplier) },
  });
  return row;
}

/**
 * Opens or closes the Product Sales window — Admin-only, deliberately a one-click toggle
 * separate from the general settings form since it's expected to be flipped at the start/end of
 * each sales period (e.g. the festive season) rather than edited alongside org-wide policy.
 * While closed, neither a member's purchase request nor a staff-created sale can go through.
 */
export async function setProductSalesOpen(ctx: Ctx, open: boolean) {
  if (ctx.role !== "ADMIN") throw new ForbiddenError("settings.manage");
  const before = await getSettings(ctx);
  const row = await db.cooperativeSettings.upsert({
    where: { id: before.id, ...orgScope(ctx) },
    create: { productSalesOpen: open, updatedById: ctx.userId, ...orgScope(ctx) },
    update: { productSalesOpen: open, updatedById: ctx.userId },
  });
  cached.clear();

  await logAudit(ctx, {
    action: open ? "PRODUCT_SALES_OPENED" : "PRODUCT_SALES_CLOSED",
    entityType: "CooperativeSettings",
    entityId: row.id,
    before: { productSalesOpen: before.productSalesOpen },
    after: { productSalesOpen: row.productSalesOpen },
  });
  return row;
}

/**
 * The org-wide default dividend distribution method — snapshotted onto each new SurplusDeclaration
 * at draft time (see declareOrRecomputeDraft() in dividends.ts), so changing this never alters an
 * already-drafted or approved declaration's own workflow.
 */
export async function setDividendDistributionMethod(ctx: Ctx, method: DividendDistributionMethod) {
  requireSettingsManage(ctx);
  const before = await getSettings(ctx);
  const row = await db.cooperativeSettings.upsert({
    where: { id: before.id, ...orgScope(ctx) },
    create: { dividendDistributionMethod: method, updatedById: ctx.userId, ...orgScope(ctx) },
    update: { dividendDistributionMethod: method, updatedById: ctx.userId },
  });
  cached.clear();

  await logAudit(ctx, {
    action: "DIVIDEND_DISTRIBUTION_METHOD_UPDATED",
    entityType: "CooperativeSettings",
    entityId: row.id,
    before: { dividendDistributionMethod: before.dividendDistributionMethod },
    after: { dividendDistributionMethod: row.dividendDistributionMethod },
  });
  return row;
}

export interface AppropriationRatesInput {
  reserveFundRate: number;
  educationFundRate: number;
  dividendRate: number;
  honorariumRate: number;
  meetingExpensesRate: number;
  dividendSavingsRatio: number;
  dividendRepaymentRatio: number;
}

const RATE_SUM_TOLERANCE = 0.0005; // guards against float noise, not real policy drift

/**
 * The five appropriation rates (reserve/education/dividend/honorarium/meeting) must sum to
 * 100% of surplus, and the dividend pool's own savings/repayment split must sum to 100% of
 * the dividend — both checked here rather than at declaration time, so a bad policy edit is
 * caught immediately instead of silently producing an unbalanced declaration months later.
 */
export async function setAppropriationRates(ctx: Ctx, input: AppropriationRatesInput) {
  requireSettingsManage(ctx);
  const appropriationSum =
    input.reserveFundRate + input.educationFundRate + input.dividendRate + input.honorariumRate + input.meetingExpensesRate;
  if (Math.abs(appropriationSum - 1) > RATE_SUM_TOLERANCE) {
    throw new Error(`Reserve + Education + Dividend + Honorarium + Meeting rates must sum to 100% (currently ${(appropriationSum * 100).toFixed(2)}%).`);
  }
  const dividendSplitSum = input.dividendSavingsRatio + input.dividendRepaymentRatio;
  if (Math.abs(dividendSplitSum - 1) > RATE_SUM_TOLERANCE) {
    throw new Error(`Savings + Loan repayment allocation ratios must sum to 100% (currently ${(dividendSplitSum * 100).toFixed(2)}%).`);
  }
  for (const [label, v] of Object.entries(input)) {
    if (v < 0) throw new Error(`${label} cannot be negative.`);
  }

  const before = await getSettings(ctx);
  const row = await db.cooperativeSettings.upsert({
    where: { id: before.id, ...orgScope(ctx) },
    create: { ...input, updatedById: ctx.userId, ...orgScope(ctx) },
    update: { ...input, updatedById: ctx.userId },
  });
  cached.clear();

  await logAudit(ctx, {
    action: "APPROPRIATION_RATES_UPDATED",
    entityType: "CooperativeSettings",
    entityId: row.id,
    before: {
      reserveFundRate: before.reserveFundRate,
      educationFundRate: before.educationFundRate,
      dividendRate: before.dividendRate,
      honorariumRate: before.honorariumRate,
      meetingExpensesRate: before.meetingExpensesRate,
      dividendSavingsRatio: before.dividendSavingsRatio,
      dividendRepaymentRatio: before.dividendRepaymentRatio,
    },
    after: input,
  });
  return row;
}

/**
 * The Reserve/Education fund balances carried forward from before this cooperative adopted
 * coopms — set once, for whichever year the financial-statements feature goes live. Every later
 * year's closing fund balance is this plus the sum of that fund's amount across every APPROVED
 * SurplusDeclaration since (see financials.ts). Not expected to be edited again once set.
 */
export async function setLegacyFundOpeningBalances(
  ctx: Ctx,
  input: { legacyReserveFundOpeningBalance: number; legacyEducationFundOpeningBalance: number },
) {
  requireSettingsManage(ctx);
  if (input.legacyReserveFundOpeningBalance < 0 || input.legacyEducationFundOpeningBalance < 0) {
    throw new Error("Opening fund balances cannot be negative.");
  }
  const before = await getSettings(ctx);
  const row = await db.cooperativeSettings.upsert({
    where: { id: before.id, ...orgScope(ctx) },
    create: {
      legacyReserveFundOpeningBalance: round2(input.legacyReserveFundOpeningBalance),
      legacyEducationFundOpeningBalance: round2(input.legacyEducationFundOpeningBalance),
      updatedById: ctx.userId,
      ...orgScope(ctx),
    },
    update: {
      legacyReserveFundOpeningBalance: round2(input.legacyReserveFundOpeningBalance),
      legacyEducationFundOpeningBalance: round2(input.legacyEducationFundOpeningBalance),
      updatedById: ctx.userId,
    },
  });
  cached.clear();

  await logAudit(ctx, {
    action: "LEGACY_FUND_BALANCES_UPDATED",
    entityType: "CooperativeSettings",
    entityId: row.id,
    before: {
      legacyReserveFundOpeningBalance: before.legacyReserveFundOpeningBalance,
      legacyEducationFundOpeningBalance: before.legacyEducationFundOpeningBalance,
    },
    after: input,
  });
  return row;
}

export interface LoanProductInput {
  name: string;
  interestRate: number;
  durationMonths: number;
  repaymentType: RepaymentType;
}

export async function listLoanProducts(activeOnly = true, ctx?: Ctx) {
  return db.loanProduct.findMany({
    where: { ...(activeOnly ? { isActive: true } : {}), ...orgScope(ctx) },
    orderBy: { name: "asc" },
  });
}

export async function createLoanProduct(ctx: Ctx, input: LoanProductInput) {
  requireSettingsManage(ctx);
  if (!input.name.trim()) throw new Error("Product name is required.");
  if (input.durationMonths <= 0) throw new Error("Duration must be at least 1 month.");
  const product = await db.loanProduct.create({
    data: {
      name: input.name.trim(),
      interestRate: input.interestRate,
      durationMonths: input.durationMonths,
      repaymentType: input.repaymentType,
      ...orgScope(ctx),
    },
  });
  await logAudit(ctx, { action: "LOAN_PRODUCT_CREATED", entityType: "LoanProduct", entityId: product.id, after: product });
  return product;
}

export async function setLoanProductActive(ctx: Ctx, id: string, isActive: boolean) {
  requireSettingsManage(ctx);
  const product = await db.loanProduct.update({ where: { id, ...orgScope(ctx) }, data: { isActive } });
  await logAudit(ctx, { action: isActive ? "LOAN_PRODUCT_ACTIVATED" : "LOAN_PRODUCT_DEACTIVATED", entityType: "LoanProduct", entityId: id, after: product });
  return product;
}

export interface AssetPurchaseSettingsValue {
  id: string;
  minMembershipMonths: number;
  minSavingsBalance: number;
  blockIfLoanDefaulted: boolean;
  minDepositPercent: number;
  maxInstalmentMonths: number;
  defaultInterestRatePercent: number;
  adminChargePercent: number;
  latePenaltyRatePercent: number;
  gracePeriodDays: number;
  earlyRepaymentDiscountPercent: number;
  cancellationChargePercent: number;
}

/** Same "one row, created with defaults on first read" singleton pattern as CooperativeSettings
 * above, kept as its own table since this feature's config shape (eligibility + payment-policy
 * knobs) is module-specific — consistent with LoanProduct already being separate. */
export async function getAssetPurchaseSettings(ctx?: Ctx): Promise<AssetPurchaseSettingsValue> {
  const existing = await db.assetPurchaseSettings.findFirst({ where: { ...orgScope(ctx) } });
  const row = existing ?? (await db.assetPurchaseSettings.create({ data: { ...orgScope(ctx) } }));
  return {
    id: row.id,
    minMembershipMonths: row.minMembershipMonths,
    minSavingsBalance: num(row.minSavingsBalance),
    blockIfLoanDefaulted: row.blockIfLoanDefaulted,
    minDepositPercent: num(row.minDepositPercent),
    maxInstalmentMonths: row.maxInstalmentMonths,
    defaultInterestRatePercent: num(row.defaultInterestRatePercent),
    adminChargePercent: num(row.adminChargePercent),
    latePenaltyRatePercent: num(row.latePenaltyRatePercent),
    gracePeriodDays: row.gracePeriodDays,
    earlyRepaymentDiscountPercent: num(row.earlyRepaymentDiscountPercent),
    cancellationChargePercent: num(row.cancellationChargePercent),
  };
}

const cachedAssetPurchaseSettings = new Map<string, { value: AssetPurchaseSettingsValue; at: number }>();

export async function getCachedAssetPurchaseSettings(ctx?: Ctx): Promise<AssetPurchaseSettingsValue> {
  const key = ctx?.organizationId ?? "default";
  const hit = cachedAssetPurchaseSettings.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await getAssetPurchaseSettings(ctx);
  cachedAssetPurchaseSettings.set(key, { value, at: Date.now() });
  return value;
}

export async function updateAssetPurchaseSettings(
  ctx: Ctx,
  input: {
    minMembershipMonths: number;
    minSavingsBalance: number;
    blockIfLoanDefaulted: boolean;
    minDepositPercent: number;
    maxInstalmentMonths: number;
    defaultInterestRatePercent: number;
    adminChargePercent: number;
    latePenaltyRatePercent: number;
    gracePeriodDays: number;
    earlyRepaymentDiscountPercent: number;
    cancellationChargePercent: number;
  },
) {
  requireSettingsManage(ctx);
  if (input.minMembershipMonths < 0) throw new Error("Minimum membership duration cannot be negative.");
  if (input.minSavingsBalance < 0) throw new Error("Minimum savings balance cannot be negative.");
  if (input.minDepositPercent < 0 || input.minDepositPercent > 100) throw new Error("Minimum deposit percentage must be between 0 and 100.");
  if (input.maxInstalmentMonths <= 0) throw new Error("Maximum instalment duration must be at least 1 month.");
  if (input.defaultInterestRatePercent < 0) throw new Error("Default interest rate cannot be negative.");
  if (input.adminChargePercent < 0 || input.adminChargePercent > 100) throw new Error("Admin charge percentage must be between 0 and 100.");
  if (input.latePenaltyRatePercent < 0 || input.latePenaltyRatePercent > 100) throw new Error("Late penalty rate must be between 0 and 100.");
  if (input.gracePeriodDays < 0) throw new Error("Grace period cannot be negative.");
  if (input.earlyRepaymentDiscountPercent < 0 || input.earlyRepaymentDiscountPercent > 100) {
    throw new Error("Early-repayment discount percentage must be between 0 and 100.");
  }
  if (input.cancellationChargePercent < 0 || input.cancellationChargePercent > 100) {
    throw new Error("Cancellation charge percentage must be between 0 and 100.");
  }

  const before = await getAssetPurchaseSettings(ctx);
  const row = await db.assetPurchaseSettings.upsert({
    where: { id: before.id, ...orgScope(ctx) },
    create: { ...input, updatedById: ctx.userId, ...orgScope(ctx) },
    update: { ...input, updatedById: ctx.userId },
  });
  cachedAssetPurchaseSettings.clear();

  await logAudit(ctx, {
    action: "ASSET_PURCHASE_SETTINGS_UPDATED",
    entityType: "AssetPurchaseSettings",
    entityId: row.id,
    before,
    after: input,
  });
  return row;
}
