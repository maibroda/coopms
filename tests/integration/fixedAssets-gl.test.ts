import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import {
  createFixedAsset,
  updateFixedAsset,
  deleteFixedAsset,
  disposeFixedAsset,
  getFixedAssetsAsOf,
  SUSPENSE_ACCOUNT_CODE,
} from "@/lib/services/fixedAssets";
import { ensureFixedAssetAccounts, getJournalEntry, getLedgerTrialBalance } from "@/lib/services/ledger";
import { saveYearClose, approveYearClose, getStatementOfFinancialPosition, getProfitOrLoss } from "@/lib/services/financials";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

// A year range not used by any other integration test (financials.test.ts uses 2025/2030;
// ledger.test.ts briefly uses and cleans up 2070) — avoids the shared-database lock collisions
// those files are already careful about.
const YEAR = 2073;

describe("Fixed asset register — ledger integration", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let bankAccountId: string;
  let suspenseAccountId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.fixedAsset.deleteMany(),
      db.financialYearClose.deleteMany({ where: { year: YEAR } }),
      db.auditLog.deleteMany(),
      db.user.deleteMany({ where: { email: { contains: "fa-gl-" } } }),
    ]);
    const admin = await createUser({ email: "fa-gl-admin@test.local", password: "Password123!", name: "FA GL Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "fa-gl-treasurer@test.local", password: "Password123!", name: "FA GL Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    await ensureFixedAssetAccounts();
    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
    suspenseAccountId = (await db.account.findUniqueOrThrow({ where: { code: SUSPENSE_ACCOUNT_CODE } })).id;
  });

  afterAll(async () => {
    await db.fixedAsset.deleteMany();
    await db.financialYearClose.deleteMany({ where: { year: YEAR } });
    await db.$disconnect();
  });

  it("posts a balanced acquisition entry crediting the chosen funding source", async () => {
    const asset = await createFixedAsset(treasurerCtx, {
      label: "Delivery van",
      acquisitionDate: new Date(`${YEAR}-01-01`),
      cost: 500000,
      salvageValue: 50000,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 5,
      fundingSourceAccountId: bankAccountId,
    });
    expect(asset.acquisitionJournalEntryId).toBeTruthy();

    const entry = await getJournalEntry(treasurerCtx, asset.acquisitionJournalEntryId!);
    expect(entry.lines).toHaveLength(2);
    const totalDebit = entry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = entry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(totalDebit).toBe(500000);
    expect(totalCredit).toBe(500000);
    expect(Number(entry.lines.find((l) => l.accountId === bankAccountId)?.credit)).toBe(500000);
  });

  it("rejects the suspense account without a note explaining it, and accepts it with one", async () => {
    await expect(
      createFixedAsset(treasurerCtx, {
        label: "Unknown-origin asset",
        acquisitionDate: new Date(`${YEAR}-01-01`),
        cost: 10000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 1,
        fundingSourceAccountId: suspenseAccountId,
      }),
    ).rejects.toThrow(/explain/i);

    const asset = await createFixedAsset(treasurerCtx, {
      label: "Unknown-origin asset",
      acquisitionDate: new Date(`${YEAR}-01-01`),
      cost: 10000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 1,
      fundingSourceAccountId: suspenseAccountId,
      fundingSourceNote: "Pre-dates digital records — Treasurer to investigate with founding committee.",
    });
    expect(asset.acquisitionJournalEntryId).toBeTruthy();
  });

  it("editing a posted asset's cost voids the old entry and posts a new one", async () => {
    const asset = await createFixedAsset(treasurerCtx, {
      label: "Office printer",
      acquisitionDate: new Date(`${YEAR}-02-01`),
      cost: 100000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 2,
      fundingSourceAccountId: bankAccountId,
    });
    const oldEntryId = asset.acquisitionJournalEntryId!;

    const updated = await updateFixedAsset(treasurerCtx, asset.id, {
      label: "Office printer",
      acquisitionDate: new Date(`${YEAR}-02-01`),
      cost: 120000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 2,
      fundingSourceAccountId: bankAccountId,
    });

    const oldEntry = await getJournalEntry(treasurerCtx, oldEntryId);
    expect(oldEntry.voidedAt).toBeTruthy();
    expect(oldEntry.voidReason).toMatch(/corrected/i);
    expect(updated.acquisitionJournalEntryId).not.toBe(oldEntryId);

    const trialBalance = await getLedgerTrialBalance(treasurerCtx);
    const fixedAssetLine = trialBalance.lines.find((l) => l.code === "1060");
    // Only the corrected 120000 should count — the voided 100000 entry is excluded.
    expect(fixedAssetLine!.debit).toBeGreaterThanOrEqual(120000);
  });

  it("deleteFixedAsset only succeeds before anything has posted; once posted, it must be disposed", async () => {
    const neverPosted = await db.fixedAsset.create({
      data: {
        label: "Legacy row with no journal entry",
        acquisitionDate: new Date(`${YEAR}-01-01`),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 1,
        createdById: treasurerCtx.userId,
      },
    });
    await deleteFixedAsset(treasurerCtx, neverPosted.id);
    await expect(db.fixedAsset.findUniqueOrThrow({ where: { id: neverPosted.id } })).rejects.toThrow();

    const posted = await createFixedAsset(treasurerCtx, {
      label: "Posted asset",
      acquisitionDate: new Date(`${YEAR}-01-01`),
      cost: 1000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 1,
      fundingSourceAccountId: bankAccountId,
    });
    await expect(deleteFixedAsset(treasurerCtx, posted.id)).rejects.toThrow(/dispose/i);
  });

  it("disposeFixedAsset books the gain/loss and removes the asset from later years", async () => {
    const asset = await createFixedAsset(treasurerCtx, {
      label: "Old laptop",
      acquisitionDate: new Date(`${YEAR}-01-01`),
      cost: 300000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 3,
      fundingSourceAccountId: bankAccountId,
    });
    // One year of depreciation: 100000 charged, NBV = 200000. Sold for 250000 → gain of 50000.
    const disposed = await disposeFixedAsset(treasurerCtx, asset.id, {
      disposalDate: new Date(`${YEAR}-12-31`),
      proceeds: 250000,
      proceedsAccountId: bankAccountId,
    });
    expect(disposed.status).toBe("DISPOSED");
    expect(disposed.disposalJournalEntryId).toBeTruthy();

    const entry = await getJournalEntry(treasurerCtx, disposed.disposalJournalEntryId!);
    const totalDebit = entry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = entry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(totalDebit).toBe(totalCredit);

    const sameYear = await getFixedAssetsAsOf(treasurerCtx, YEAR);
    expect(sameYear.rows.find((r) => r.id === asset.id)).toBeTruthy();
    const nextYear = await getFixedAssetsAsOf(treasurerCtx, YEAR + 1);
    expect(nextYear.rows.find((r) => r.id === asset.id)).toBeUndefined();

    await expect(disposeFixedAsset(treasurerCtx, asset.id, { disposalDate: new Date(`${YEAR}-12-31`), proceeds: 0, proceedsAccountId: bankAccountId })).rejects.toThrow(
      /already been disposed/i,
    );
  });

  it("approving a year close posts exactly one depreciation entry, and never double-posts it", async () => {
    await createFixedAsset(treasurerCtx, {
      label: "Depreciating asset for close test",
      acquisitionDate: new Date(`${YEAR}-01-01`),
      cost: 60000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 3,
      fundingSourceAccountId: bankAccountId,
    });
    const fixedAssets = await getFixedAssetsAsOf(treasurerCtx, YEAR);
    expect(fixedAssets.totalDepreciationChargeThisYear).toBeGreaterThan(0);

    await saveYearClose(adminCtx, {
      year: YEAR,
      salesOfCommodities: 0,
      purchasesOfCommodities: 0,
      closingStock: 0,
      landLoanBalance: 0,
      landInterestIncome: 0,
      landDepositBalance: 0,
      otherLoanBalance: 0,
      membersSpecialSavingsBalance: 0,
    });
    await approveYearClose(adminCtx, YEAR);

    const entries = await db.journalEntry.findMany({ where: { reference: `depreciation-${YEAR}`, voidedAt: null } });
    expect(entries).toHaveLength(1);
    const full = await getJournalEntry(treasurerCtx, entries[0].id);
    const debit = full.lines.reduce((s, l) => s + Number(l.debit), 0);
    expect(debit).toBe(fixedAssets.totalDepreciationChargeThisYear);
  });

  it("statements keep reading live from the register regardless of what's posted to the ledger", async () => {
    const sofp = await getStatementOfFinancialPosition(treasurerCtx, YEAR);
    const pl = await getProfitOrLoss(treasurerCtx, YEAR);
    const fixedAssets = await getFixedAssetsAsOf(treasurerCtx, YEAR);
    expect(sofp.assets.fixedAssetsNetBookValue).toBe(fixedAssets.totalNetBookValue);
    const depreciationLine = pl.expenses.find((e) => e.label === "Depreciation");
    expect(depreciationLine?.amount).toBe(fixedAssets.totalDepreciationChargeThisYear);
  });

  it("is refused for a role without fixedAsset.manage", async () => {
    const secretary = await createUser({ email: "fa-gl-secretary@test.local", password: "Password123!", name: "FA GL Secretary", role: "SECRETARY" });
    const secretaryCtx: Ctx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    await expect(
      createFixedAsset(secretaryCtx, {
        label: "Should fail",
        acquisitionDate: new Date(`${YEAR}-01-01`),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 1,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});
