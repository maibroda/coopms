import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import { logAudit } from "./auditLog";
import { ensureFixedAssetAccounts } from "./ledger";
import {
  requireManage,
  validateFixedAssetInput,
  validateFundingSource,
  createFixedAssetInTx,
  type FixedAssetInput,
} from "./fixedAssets";
import type { Ctx } from "@/lib/auth/context";
import type { DepreciationMethod } from "@prisma/client";

const MAX_ROWS = 300;

function orgScope(ctx: Ctx | undefined): { organizationId: string } | Record<string, never> {
  return ctx?.organizationId ? { organizationId: ctx.organizationId } : {};
}

const COLUMNS = [
  { header: "Label", key: "label" },
  { header: "Category (optional)", key: "category" },
  { header: "Acquisition date (YYYY-MM-DD)", key: "acquisitionDate" },
  { header: "Cost", key: "cost" },
  { header: "Salvage value", key: "salvageValue" },
  { header: "Method (STRAIGHT_LINE/REDUCING_BALANCE)", key: "method" },
  { header: "Useful life years (straight-line only)", key: "usefulLifeYears" },
  { header: "Depreciation rate % (reducing-balance only)", key: "depreciationRatePercent" },
  { header: "Funding source account code", key: "fundingSourceCode" },
  { header: "Funding source note (required only for the suspense account)", key: "fundingSourceNote" },
];

export async function generateFixedAssetImportTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fixed Assets");
  ws.columns = COLUMNS.map((c) => ({ ...c, width: 26 }));
  ws.getRow(1).font = { bold: true };
  ws.addRow({
    label: "Office generator",
    category: "Equipment",
    acquisitionDate: "2026-01-01",
    cost: 500000,
    salvageValue: 0,
    method: "STRAIGHT_LINE",
    usefulLifeYears: 5,
    depreciationRatePercent: "",
    fundingSourceCode: "1010",
    fundingSourceNote: "",
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface FixedAssetImportRowError {
  row: number;
  message: string;
}

export interface FixedAssetImportResult {
  ok: boolean;
  imported: number;
  errors: FixedAssetImportRowError[];
}

function colIndex(headers: string[], match: string): number {
  return headers.findIndex((h) => h.includes(match));
}

/** Creates new fixed assets from a spreadsheet — a bulk version of the "Add asset" form.
 *
 * Unlike memberImport.ts's row-by-row partial success, this is deliberately all-or-nothing: every
 * row is validated up front, and only if every row passes does a single transaction create all of
 * them (and post all of their journal entries) together. A half-imported batch of financial
 * records — some posted to the ledger, some silently skipped — is worse than rejecting the whole
 * file and asking for a corrected re-upload. */
export async function importFixedAssets(ctx: Ctx, fileName: string, buffer: Buffer): Promise<FixedAssetImportResult> {
  requireManage(ctx);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("The uploaded file has no worksheet.");

  const headers = Array.from(ws.getRow(1).values as unknown[], (h) => String(h ?? "").trim().toLowerCase());
  const labelCol = colIndex(headers, "label");
  const categoryCol = colIndex(headers, "category");
  const dateCol = colIndex(headers, "acquisition date");
  const costCol = colIndex(headers, "cost");
  const salvageCol = colIndex(headers, "salvage value");
  const methodCol = colIndex(headers, "method");
  const lifeCol = colIndex(headers, "useful life years");
  const rateCol = colIndex(headers, "depreciation rate");
  const fundingCodeCol = colIndex(headers, "funding source account code");
  const fundingNoteCol = colIndex(headers, "funding source note");

  if (labelCol < 0 || dateCol < 0 || costCol < 0 || methodCol < 0 || fundingCodeCol < 0) {
    throw new Error(
      "Could not find the Label, Acquisition date, Cost, Method and Funding source account code columns. Use the provided template.",
    );
  }

  const dataRowCount = ws.rowCount - 1;
  if (dataRowCount > MAX_ROWS) {
    throw new Error(`This file has ${dataRowCount} rows — please split it into batches of ${MAX_ROWS} or fewer and re-upload.`);
  }

  const cell = (row: ExcelJS.Row, col: number) => (col >= 0 ? String(row.getCell(col).value ?? "").trim() : "");
  const numCell = (row: ExcelJS.Row, col: number) => {
    if (col < 0) return null;
    const raw = String(row.getCell(col).value ?? "").trim();
    if (!raw) return null;
    const v = row.getCell(col).value;
    return typeof v === "number" ? v : Number(v);
  };

  await ensureFixedAssetAccounts(db, ctx);

  const errors: FixedAssetImportRowError[] = [];
  const validInputs: FixedAssetInput[] = [];

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const label = cell(row, labelCol);
    const acquisitionDateRaw = cell(row, dateCol);
    if (!label && !acquisitionDateRaw) continue; // skip a fully blank row

    try {
      const acquisitionDate = new Date(acquisitionDateRaw);
      if (Number.isNaN(acquisitionDate.getTime())) throw new Error("Acquisition date is missing or invalid (use YYYY-MM-DD).");

      const method = cell(row, methodCol).toUpperCase().replace(/\s+/g, "_");
      if (method !== "STRAIGHT_LINE" && method !== "REDUCING_BALANCE") {
        throw new Error("Method must be STRAIGHT_LINE or REDUCING_BALANCE.");
      }

      const fundingCode = cell(row, fundingCodeCol);
      if (!fundingCode) throw new Error("Funding source account code is required.");
      const fundingAccount = await db.account.findFirst({ where: { code: fundingCode, ...orgScope(ctx) } });
      if (!fundingAccount) throw new Error(`No account found with code "${fundingCode}".`);

      const input: FixedAssetInput = {
        label,
        category: cell(row, categoryCol) || null,
        acquisitionDate,
        cost: numCell(row, costCol) ?? 0,
        salvageValue: numCell(row, salvageCol) ?? 0,
        depreciationMethod: method as DepreciationMethod,
        usefulLifeYears: method === "STRAIGHT_LINE" ? numCell(row, lifeCol) : null,
        depreciationRatePercent: method === "REDUCING_BALANCE" ? numCell(row, rateCol) : null,
        fundingSourceAccountId: fundingAccount.id,
        fundingSourceNote: cell(row, fundingNoteCol) || null,
      };

      validateFixedAssetInput(input);
      await validateFundingSource(db, input);

      validInputs.push(input);
    } catch (e) {
      errors.push({ row: r, message: (e as Error).message });
    }
  }

  if (errors.length > 0) {
    return { ok: false, imported: 0, errors };
  }
  if (validInputs.length === 0) {
    throw new Error("No data rows found in the uploaded file.");
  }

  await db.$transaction(
    async (tx) => {
      for (const input of validInputs) {
        await createFixedAssetInTx(tx, ctx, input);
      }
    },
    { timeout: Math.max(10000, validInputs.length * 300) },
  );

  await logAudit(ctx, {
    action: "FIXED_ASSET_IMPORT",
    entityType: "FixedAsset",
    entityId: "bulk-import",
    after: { fileName, imported: validInputs.length },
  });

  return { ok: true, imported: validInputs.length, errors: [] };
}
