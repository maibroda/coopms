import ExcelJS from "exceljs";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { generateFixedAssetImportTemplate, importFixedAssets } from "@/lib/services/fixedAssetImport";
import { ensureFixedAssetAccounts, SUSPENSE_ACCOUNT_CODE } from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

// A year not used by any other integration test's fixed-asset data (financials.test.ts uses
// 2025/2030, fixedAssets-gl.test.ts uses 2073) — avoids shared-database collisions.
const YEAR = 2076;

const HEADERS = [
  "Label",
  "Category (optional)",
  "Acquisition date (YYYY-MM-DD)",
  "Cost",
  "Salvage value",
  "Method (STRAIGHT_LINE/REDUCING_BALANCE)",
  "Useful life years (straight-line only)",
  "Depreciation rate % (reducing-balance only)",
  "Funding source account code",
  "Funding source note (required only for the suspense account)",
];

async function buildSheet(rows: (string | number)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fixed Assets");
  ws.addRow(HEADERS);
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("Fixed asset bulk import", () => {
  let treasurerCtx: Ctx;

  beforeAll(async () => {
    await db.$transaction([
      db.fixedAsset.deleteMany({ where: { acquisitionDate: { gte: new Date(`${YEAR}-01-01`), lt: new Date(`${YEAR + 1}-01-01`) } } }),
      db.user.deleteMany({ where: { email: { contains: "fa-import-" } } }),
    ]);
    const treasurer = await createUser({ email: "fa-import-treasurer@test.local", password: "Password123!", name: "FA Import Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    await ensureFixedAssetAccounts();
  });

  afterAll(async () => {
    await db.fixedAsset.deleteMany({ where: { acquisitionDate: { gte: new Date(`${YEAR}-01-01`), lt: new Date(`${YEAR + 1}-01-01`) } } });
    await db.$disconnect();
  });

  it("imports the generated template's own example row cleanly", async () => {
    const buffer = await generateFixedAssetImportTemplate();
    const result = await importFixedAssets(treasurerCtx, "template.xlsx", buffer);
    expect(result.ok).toBe(true);
    expect(result.imported).toBe(1);

    const created = await db.fixedAsset.findFirstOrThrow({ where: { label: "Office generator" } });
    expect(created.acquisitionJournalEntryId).toBeTruthy();
    await db.fixedAsset.delete({ where: { id: created.id } });
  });

  it("imports a valid multi-row sheet atomically, posting one journal entry per row", async () => {
    const buffer = await buildSheet([
      ["Import Chair A", "Furniture", `${YEAR}-01-01`, 50000, 0, "STRAIGHT_LINE", 5, "", "1010", ""],
      ["Import Printer B", "Equipment", `${YEAR}-01-01`, 80000, 10000, "REDUCING_BALANCE", "", 20, "1010", ""],
      ["Import Unknown-origin C", "", `${YEAR}-01-01`, 20000, 0, "STRAIGHT_LINE", 2, "", SUSPENSE_ACCOUNT_CODE, "Pre-dates digital records."],
    ]);

    const result = await importFixedAssets(treasurerCtx, "batch.xlsx", buffer);
    expect(result.ok).toBe(true);
    expect(result.imported).toBe(3);

    const created = await db.fixedAsset.findMany({ where: { label: { in: ["Import Chair A", "Import Printer B", "Import Unknown-origin C"] } } });
    expect(created).toHaveLength(3);
    for (const asset of created) expect(asset.acquisitionJournalEntryId).toBeTruthy();
  });

  it("rejects the whole file if any row is invalid, creating nothing", async () => {
    const buffer = await buildSheet([
      ["Import Valid A", "", `${YEAR}-02-01`, 30000, 0, "STRAIGHT_LINE", 3, "", "1010", ""],
      ["Import Bad Row B", "", `${YEAR}-02-01`, 15000, 0, "STRAIGHT_LINE", 3, "", "", ""], // missing funding code
      ["Import Valid C", "", `${YEAR}-02-01`, 40000, 0, "STRAIGHT_LINE", 4, "", "1010", ""],
    ]);

    const result = await importFixedAssets(treasurerCtx, "bad-batch.xlsx", buffer);
    expect(result.ok).toBe(false);
    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].row).toBe(3); // header is row 1, so "Import Bad Row B" is row 3

    const created = await db.fixedAsset.findMany({ where: { label: { in: ["Import Valid A", "Import Bad Row B", "Import Valid C"] } } });
    expect(created).toHaveLength(0);
  });

  it("rejects a sheet with more rows than the batch limit, before writing anything", async () => {
    const rows: (string | number)[][] = [];
    for (let i = 0; i < 301; i++) {
      rows.push([`Import Oversized ${i}`, "", `${YEAR}-03-01`, 1000, 0, "STRAIGHT_LINE", 1, "", "1010", ""]);
    }
    const buffer = await buildSheet(rows);
    await expect(importFixedAssets(treasurerCtx, "too-big.xlsx", buffer)).rejects.toThrow(/split it into batches/i);

    const created = await db.fixedAsset.count({ where: { label: { startsWith: "Import Oversized" } } });
    expect(created).toBe(0);
  });

  it("is refused for a role without fixedAsset.manage", async () => {
    const secretary = await createUser({ email: "fa-import-secretary@test.local", password: "Password123!", name: "FA Import Secretary", role: "SECRETARY" });
    const secretaryCtx: Ctx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    const buffer = await buildSheet([["Import Should Fail", "", `${YEAR}-01-01`, 1000, 0, "STRAIGHT_LINE", 1, "", "1010", ""]]);
    await expect(importFixedAssets(secretaryCtx, "refused.xlsx", buffer)).rejects.toThrow(ForbiddenError);
  });
});
