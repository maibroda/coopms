import { db, type Db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import {
  postJournalEntry,
  voidJournalEntry,
  ensureFixedAssetAccounts,
  FIXED_ASSET_ACCOUNT_CODE,
  ACCUMULATED_DEPRECIATION_CODE,
  DISPOSAL_GAIN_LOSS_CODE,
  SUSPENSE_ACCOUNT_CODE,
} from "./ledger";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { DepreciationMethod, FixedAsset, Prisma } from "@prisma/client";

export { SUSPENSE_ACCOUNT_CODE };

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "reports.view")) throw new ForbiddenError("reports.view");
}
export function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "fixedAsset.manage")) throw new ForbiddenError("fixedAsset.manage");
}

function orgScope(ctx: Ctx | undefined): { organizationId: string } | Record<string, never> {
  return ctx?.organizationId ? { organizationId: ctx.organizationId } : {};
}

export async function accountIdByCode(tx: Db | Prisma.TransactionClient, code: string, ctx: Ctx | undefined): Promise<string> {
  const account = await tx.account.findFirstOrThrow({ where: { code, ...orgScope(ctx) } });
  return account.id;
}

// -------------------------------------------------------------------------------------------
// Depreciation math — pure, stateless, recomputed on every call (no stored schedule or
// year-close snapshot), matching the rest of financials.ts's "derive live" philosophy. Full-year
// charge in the acquisition year, no monthly pro-ration, per the cooperative's own decision.
// -------------------------------------------------------------------------------------------

interface DepreciableAsset {
  acquisitionDate: Date;
  cost: number;
  salvageValue: number;
  depreciationMethod: DepreciationMethod;
  usefulLifeYears: number | null;
  depreciationRatePercent: number | null;
}

export function accumulatedDepreciation(asset: DepreciableAsset, asOfYear: number): number {
  const acquisitionYear = asset.acquisitionDate.getUTCFullYear();
  if (asOfYear < acquisitionYear) return 0;
  const depreciableBase = round2(asset.cost - asset.salvageValue);
  if (depreciableBase <= 0) return 0;

  if (asset.depreciationMethod === "STRAIGHT_LINE") {
    const usefulLifeYears = asset.usefulLifeYears ?? 1;
    const perYearCharge = round2(depreciableBase / usefulLifeYears);
    const yearsCharged = Math.min(usefulLifeYears, asOfYear - acquisitionYear + 1);
    return round2(Math.min(depreciableBase, perYearCharge * yearsCharged));
  }

  // REDUCING_BALANCE: each year's charge is a flat % of the previous year-end net book value,
  // floored so the balance never drops below salvage value.
  const rate = (asset.depreciationRatePercent ?? 0) / 100;
  let nbv = asset.cost;
  for (let year = acquisitionYear; year <= asOfYear; year++) {
    const charge = round2(nbv * rate);
    nbv = Math.max(asset.salvageValue, round2(nbv - charge));
  }
  return round2(asset.cost - nbv);
}

export function netBookValueAsOf(asset: DepreciableAsset, year: number): number {
  return round2(asset.cost - accumulatedDepreciation(asset, year));
}

export function depreciationChargeForYear(asset: DepreciableAsset, year: number): number {
  const acquisitionYear = asset.acquisitionDate.getUTCFullYear();
  if (year < acquisitionYear) return 0;
  return round2(accumulatedDepreciation(asset, year) - accumulatedDepreciation(asset, year - 1));
}

// -------------------------------------------------------------------------------------------
// Register CRUD
// -------------------------------------------------------------------------------------------

export interface FixedAssetInput {
  label: string;
  category?: string | null;
  acquisitionDate: Date;
  cost: number;
  salvageValue: number;
  depreciationMethod: DepreciationMethod;
  usefulLifeYears?: number | null;
  depreciationRatePercent?: number | null;
  fundingSourceAccountId: string;
  fundingSourceNote?: string | null;
}

export function validateFixedAssetInput(input: FixedAssetInput) {
  if (!input.label.trim()) throw new Error("Asset label is required.");
  if (!(input.cost > 0)) throw new Error("Cost must be greater than zero.");
  if (input.salvageValue < 0) throw new Error("Salvage value cannot be negative.");
  if (input.salvageValue >= input.cost) throw new Error("Salvage value must be less than cost.");

  if (input.depreciationMethod === "STRAIGHT_LINE") {
    if (!input.usefulLifeYears || !Number.isInteger(input.usefulLifeYears) || input.usefulLifeYears <= 0) {
      throw new Error("Useful life (whole years) is required for straight-line depreciation.");
    }
    if (input.depreciationRatePercent != null) {
      throw new Error("Straight-line depreciation uses a useful life, not a rate — leave the rate blank.");
    }
  } else {
    if (input.depreciationRatePercent == null || input.depreciationRatePercent <= 0 || input.depreciationRatePercent > 100) {
      throw new Error("A depreciation rate between 0 and 100% is required for reducing-balance depreciation.");
    }
    if (input.usefulLifeYears != null) {
      throw new Error("Reducing-balance depreciation uses a rate, not a useful life — leave the useful life blank.");
    }
  }

  if (!input.fundingSourceAccountId) throw new Error("Select where this asset's funding came from.");
}

/** The funding source must be a real, active account of the right kind — never Income/Expense —
 * and the suspense account specifically needs a note naming who will resolve it and why, per the
 * rule that suspense is never a silent permanent balancing entry. */
export async function validateFundingSource(tx: Db | Prisma.TransactionClient, input: FixedAssetInput) {
  const account = await tx.account.findUnique({ where: { id: input.fundingSourceAccountId } });
  if (!account || !account.isActive) throw new Error("The selected funding source account could not be found or is inactive.");
  if (account.type === "INCOME" || account.type === "EXPENSE") {
    throw new Error("Choose a Bank, Liability, or Equity account as the funding source — not an income or expense account.");
  }
  if (account.code === SUSPENSE_ACCOUNT_CODE && !input.fundingSourceNote?.trim()) {
    throw new Error("Explain why this asset's funding source is unknown (who will investigate and resolve it).");
  }
}

/** Once a fiscal year at or after an asset's acquisition year has an APPROVED financial-year
 * close, that year's published figures already reflect this asset's depreciation — the figures
 * that fed into them can no longer be silently changed. */
async function assertNotLocked(acquisitionDate: Date, tx: Db | Prisma.TransactionClient = db, ctx?: Ctx) {
  const lockingClose = await tx.financialYearClose.findFirst({
    where: { status: "APPROVED", year: { gte: acquisitionDate.getUTCFullYear() }, ...orgScope(ctx) },
    orderBy: { year: "asc" },
  });
  if (lockingClose) {
    throw new Error(
      `Cannot change this asset's figures — ${lockingClose.year}'s financial year close is already approved and would be affected.`,
    );
  }
}

export async function listFixedAssets(ctx: Ctx) {
  requireView(ctx);
  return db.fixedAsset.findMany({ where: { ...orgScope(ctx) }, orderBy: { acquisitionDate: "asc" } });
}

/** The body of createFixedAsset, parametrized over a transaction client so a bulk importer can
 * run many of these inside one shared transaction (atomic all-or-nothing) instead of each asset
 * committing on its own. */
export async function createFixedAssetInTx(tx: Prisma.TransactionClient, ctx: Ctx, input: FixedAssetInput): Promise<FixedAsset> {
  await ensureFixedAssetAccounts(tx, ctx);
  await validateFundingSource(tx, input);
  // Deliberately no assertNotLocked here on the acquisition date: a historical asset can always
  // be registered later, even one acquired in an already-closed year — reports compute live and
  // will pick it up regardless (see tests/integration/financials.test.ts). Only editing or
  // disposing of an asset that already fed into a close is locked.

  const asset = await tx.fixedAsset.create({
    data: {
      label: input.label.trim(),
      category: input.category?.trim() || null,
      acquisitionDate: input.acquisitionDate,
      cost: round2(input.cost),
      salvageValue: round2(input.salvageValue),
      depreciationMethod: input.depreciationMethod,
      usefulLifeYears: input.usefulLifeYears ?? null,
      depreciationRatePercent: input.depreciationRatePercent ?? null,
      fundingSourceAccountId: input.fundingSourceAccountId,
      fundingSourceNote: input.fundingSourceNote?.trim() || null,
      createdById: ctx.userId,
      ...orgScope(ctx),
    },
  });

  const fixedAssetAccountId = await accountIdByCode(tx, FIXED_ASSET_ACCOUNT_CODE, ctx);
  // Posted dated today, not at the (possibly backdated/already-locked) acquisition date — the
  // ledger entry records when the bookkeeping actually happened, same reasoning as never locking
  // creation above. The true acquisition date is in the memo and on the asset record itself.
  const entry = await postJournalEntry(
    ctx,
    {
      entryDate: new Date(),
      reference: asset.id,
      memo: `Fixed asset acquired ${asset.acquisitionDate.toISOString().slice(0, 10)}: ${asset.label}`,
      lines: [
        { accountId: fixedAssetAccountId, debit: num(asset.cost), credit: 0 },
        { accountId: input.fundingSourceAccountId, debit: 0, credit: num(asset.cost) },
      ],
    },
    tx,
  );

  const posted = await tx.fixedAsset.update({ where: { id: asset.id, ...orgScope(ctx) }, data: { acquisitionJournalEntryId: entry.id } });
  await logAudit(ctx, { action: "FIXED_ASSET_CREATED", entityType: "FixedAsset", entityId: posted.id, after: posted });
  return posted;
}

export async function createFixedAsset(ctx: Ctx, input: FixedAssetInput) {
  requireManage(ctx);
  validateFixedAssetInput(input);
  return db.$transaction((tx) => createFixedAssetInTx(tx, ctx, input));
}

export async function updateFixedAsset(ctx: Ctx, id: string, input: FixedAssetInput) {
  requireManage(ctx);
  validateFixedAssetInput(input);
  const existing = await db.fixedAsset.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status === "DISPOSED") throw new Error("This asset has been disposed — it can no longer be edited.");

  const financialFieldsChanged =
    existing.acquisitionDate.getTime() !== input.acquisitionDate.getTime() ||
    num(existing.cost) !== input.cost ||
    num(existing.salvageValue) !== input.salvageValue ||
    existing.depreciationMethod !== input.depreciationMethod ||
    existing.usefulLifeYears !== (input.usefulLifeYears ?? null) ||
    (existing.depreciationRatePercent != null ? num(existing.depreciationRatePercent) : null) !== (input.depreciationRatePercent ?? null) ||
    existing.fundingSourceAccountId !== input.fundingSourceAccountId;

  if (!financialFieldsChanged) {
    const asset = await db.fixedAsset.update({
      where: { id, ...orgScope(ctx) },
      data: { label: input.label.trim(), category: input.category?.trim() || null, fundingSourceNote: input.fundingSourceNote?.trim() || null },
    });
    await logAudit(ctx, { action: "FIXED_ASSET_UPDATED", entityType: "FixedAsset", entityId: id, before: existing, after: asset });
    return asset;
  }

  // A later acquisition date than the one on file could still fall into an already-locked year
  // under the NEW date — check both.
  await assertNotLocked(existing.acquisitionDate, db, ctx);
  await assertNotLocked(input.acquisitionDate, db, ctx);

  return db.$transaction(async (tx) => {
    await ensureFixedAssetAccounts(tx, ctx);
    await validateFundingSource(tx, input);

    if (existing.acquisitionJournalEntryId) {
      await voidJournalEntry(ctx, existing.acquisitionJournalEntryId, "Asset figures corrected", tx);
    }

    const fixedAssetAccountId = await accountIdByCode(tx, FIXED_ASSET_ACCOUNT_CODE, ctx);
    const cost = round2(input.cost);
    const entry = await postJournalEntry(
      ctx,
      {
        entryDate: new Date(),
        reference: id,
        memo: `Fixed asset acquisition corrected: ${input.label.trim()}`,
        lines: [
          { accountId: fixedAssetAccountId, debit: cost, credit: 0 },
          { accountId: input.fundingSourceAccountId, debit: 0, credit: cost },
        ],
      },
      tx,
    );

    const asset = await tx.fixedAsset.update({
      where: { id, ...orgScope(ctx) },
      data: {
        label: input.label.trim(),
        category: input.category?.trim() || null,
        acquisitionDate: input.acquisitionDate,
        cost,
        salvageValue: round2(input.salvageValue),
        depreciationMethod: input.depreciationMethod,
        usefulLifeYears: input.usefulLifeYears ?? null,
        depreciationRatePercent: input.depreciationRatePercent ?? null,
        fundingSourceAccountId: input.fundingSourceAccountId,
        fundingSourceNote: input.fundingSourceNote?.trim() || null,
        acquisitionJournalEntryId: entry.id,
      },
    });
    await logAudit(ctx, { action: "FIXED_ASSET_UPDATED", entityType: "FixedAsset", entityId: id, before: existing, after: asset });
    return asset;
  });
}

export async function deleteFixedAsset(ctx: Ctx, id: string) {
  requireManage(ctx);
  const existing = await db.fixedAsset.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.acquisitionJournalEntryId) {
    throw new Error("This asset has already been posted to the ledger — dispose of it instead of deleting it.");
  }
  await assertNotLocked(existing.acquisitionDate, db, ctx);
  await db.fixedAsset.delete({ where: { id, ...orgScope(ctx) } });
  await logAudit(ctx, { action: "FIXED_ASSET_DELETED", entityType: "FixedAsset", entityId: id, before: existing });
}

export interface DisposeFixedAssetInput {
  disposalDate: Date;
  proceeds: number;
  proceedsAccountId: string;
}

/** Removes the asset's cost and accumulated depreciation from the register, books the cash (or
 * other account) side of the sale, and plugs the difference as a gain or loss — the proper
 * accounting treatment the old hard-delete never provided. */
export async function disposeFixedAsset(ctx: Ctx, id: string, input: DisposeFixedAssetInput) {
  requireManage(ctx);
  if (!(input.proceeds >= 0)) throw new Error("Disposal proceeds cannot be negative.");
  const existing = await db.fixedAsset.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status === "DISPOSED") throw new Error("This asset has already been disposed.");
  if (input.disposalDate.getTime() < existing.acquisitionDate.getTime()) {
    throw new Error("Disposal date cannot be before the asset's acquisition date.");
  }
  await assertNotLocked(existing.acquisitionDate, db, ctx);
  await assertNotLocked(input.disposalDate, db, ctx);

  const disposalYear = input.disposalDate.getUTCFullYear();
  const asset: DepreciableAsset = {
    acquisitionDate: existing.acquisitionDate,
    cost: num(existing.cost),
    salvageValue: num(existing.salvageValue),
    depreciationMethod: existing.depreciationMethod,
    usefulLifeYears: existing.usefulLifeYears,
    depreciationRatePercent: existing.depreciationRatePercent != null ? num(existing.depreciationRatePercent) : null,
  };
  const accumDep = accumulatedDepreciation(asset, disposalYear);
  const nbv = netBookValueAsOf(asset, disposalYear);
  const proceeds = round2(input.proceeds);
  const gain = round2(proceeds - nbv); // positive = gain (credit), negative = loss (debit)

  return db.$transaction(async (tx) => {
    await ensureFixedAssetAccounts(tx, ctx);
    const proceedsAccount = await tx.account.findUnique({ where: { id: input.proceedsAccountId, ...orgScope(ctx) } });
    if (!proceedsAccount || !proceedsAccount.isActive) throw new Error("The selected proceeds account could not be found or is inactive.");

    const fixedAssetAccountId = await accountIdByCode(tx, FIXED_ASSET_ACCOUNT_CODE, ctx);
    const accumDepAccountId = await accountIdByCode(tx, ACCUMULATED_DEPRECIATION_CODE, ctx);
    const gainLossAccountId = await accountIdByCode(tx, DISPOSAL_GAIN_LOSS_CODE, ctx);

    const lines = [
      { accountId: input.proceedsAccountId, debit: proceeds, credit: 0 },
      { accountId: accumDepAccountId, debit: accumDep, credit: 0 },
      { accountId: fixedAssetAccountId, debit: 0, credit: asset.cost },
      gain >= 0
        ? { accountId: gainLossAccountId, debit: 0, credit: gain }
        : { accountId: gainLossAccountId, debit: -gain, credit: 0 },
    ].filter((l) => l.debit > 0 || l.credit > 0);

    const entry = await postJournalEntry(
      ctx,
      {
        entryDate: input.disposalDate,
        reference: id,
        memo: `Fixed asset disposed: ${existing.label}`,
        lines,
      },
      tx,
    );

    const disposed = await tx.fixedAsset.update({
      where: { id, ...orgScope(ctx) },
      data: { status: "DISPOSED", disposalDate: input.disposalDate, disposalProceeds: proceeds, disposalJournalEntryId: entry.id },
    });
    await logAudit(ctx, { action: "FIXED_ASSET_DISPOSED", entityType: "FixedAsset", entityId: id, before: existing, after: disposed });
    return disposed;
  });
}

// -------------------------------------------------------------------------------------------
// Financial-statement feed
// -------------------------------------------------------------------------------------------

export interface FixedAssetRow {
  id: string;
  label: string;
  category: string | null;
  cost: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  depreciationChargeThisYear: number;
  status: "ACTIVE" | "DISPOSED";
  fundingSourceAccountName: string | null;
  acquisitionJournalEntryId: string | null;
}

export interface FixedAssetSummary {
  rows: FixedAssetRow[];
  totalCost: number;
  totalAccumulatedDepreciation: number;
  totalNetBookValue: number;
  totalDepreciationChargeThisYear: number;
}

export async function getFixedAssetsAsOf(ctx: Ctx, year: number): Promise<FixedAssetSummary> {
  requireView(ctx);
  const assets = await db.fixedAsset.findMany({
    where: {
      acquisitionDate: { lte: new Date(Date.UTC(year, 11, 31)) },
      // A disposed asset still counts for its own disposal year (a part-year presence) but drops
      // out of every later year — the register shouldn't keep showing NBV for something that's gone.
      OR: [{ disposalDate: null }, { disposalDate: { gte: new Date(Date.UTC(year, 0, 1)) } }],
      ...orgScope(ctx),
    },
    orderBy: { acquisitionDate: "asc" },
    include: { fundingSourceAccount: true },
  });

  const rows: FixedAssetRow[] = assets.map((a) => {
    const asset: DepreciableAsset = {
      acquisitionDate: a.acquisitionDate,
      cost: num(a.cost),
      salvageValue: num(a.salvageValue),
      depreciationMethod: a.depreciationMethod,
      usefulLifeYears: a.usefulLifeYears,
      depreciationRatePercent: a.depreciationRatePercent != null ? num(a.depreciationRatePercent) : null,
    };
    return {
      id: a.id,
      label: a.label,
      category: a.category,
      cost: asset.cost,
      accumulatedDepreciation: accumulatedDepreciation(asset, year),
      netBookValue: netBookValueAsOf(asset, year),
      depreciationChargeThisYear: depreciationChargeForYear(asset, year),
      status: a.status,
      fundingSourceAccountName: a.fundingSourceAccount?.name ?? null,
      acquisitionJournalEntryId: a.acquisitionJournalEntryId,
    };
  });

  return {
    rows,
    totalCost: round2(rows.reduce((s, r) => s + r.cost, 0)),
    totalAccumulatedDepreciation: round2(rows.reduce((s, r) => s + r.accumulatedDepreciation, 0)),
    totalNetBookValue: round2(rows.reduce((s, r) => s + r.netBookValue, 0)),
    totalDepreciationChargeThisYear: round2(rows.reduce((s, r) => s + r.depreciationChargeThisYear, 0)),
  };
}

export interface FixedAssetCashActivity {
  acquisitionsCost: number;
  disposalProceeds: number;
}

/** For the Cash Flow Statement (investing activities): cost of assets acquired, and proceeds
 * from assets disposed, within `year` — distinct from getFixedAssetsAsOf's point-in-time NBV
 * view, which doesn't expose raw acquisition/disposal cash flows. */
export async function getFixedAssetCashActivity(ctx: Ctx, year: number): Promise<FixedAssetCashActivity> {
  requireView(ctx);
  const { start, end } = { start: new Date(Date.UTC(year, 0, 1)), end: new Date(Date.UTC(year, 11, 31)) };
  const [acquired, disposed] = await Promise.all([
    db.fixedAsset.aggregate({ _sum: { cost: true }, where: { acquisitionDate: { gte: start, lte: end }, ...orgScope(ctx) } }),
    db.fixedAsset.aggregate({ _sum: { disposalProceeds: true }, where: { disposalDate: { gte: start, lte: end }, ...orgScope(ctx) } }),
  ]);
  return {
    acquisitionsCost: round2(num(acquired._sum.cost)),
    disposalProceeds: round2(num(disposed._sum.disposalProceeds)),
  };
}

export type { FixedAsset };
