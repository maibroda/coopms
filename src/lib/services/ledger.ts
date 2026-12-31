import { db, type Db } from "@/lib/db";
import { logAudit } from "./auditLog";
import { round2, num } from "@/lib/money";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AccountType, Prisma } from "@prisma/client";

/** A plain Prisma client, or the `tx` passed into `db.$transaction(async (tx) => ...)` — lets a
 * caller (e.g. fixedAssets.ts) post a journal entry atomically alongside its own writes. */
type DbOrTx = Db | Prisma.TransactionClient;

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "ledger.view")) throw new ForbiddenError("ledger.view");
}
function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "ledger.manage")) throw new ForbiddenError("ledger.manage");
}
function requireAdmin(ctx: Ctx) {
  if (ctx.role !== "ADMIN") throw new Error("Only an Admin can change the chart of accounts.");
}

function orgScope(ctx: Ctx | undefined): { organizationId: string } | Record<string, never> {
  return ctx?.organizationId ? { organizationId: ctx.organizationId } : {};
}

const DEFAULT_ACCOUNTS: { code: string; name: string; type: AccountType }[] = [
  { code: "1010", name: "Bank balances", type: "ASSET" },
  { code: "1020", name: "Loan to members- normal", type: "ASSET" },
  { code: "1030", name: "Loan to members- other", type: "ASSET" },
  { code: "1040", name: "Trade debtors", type: "ASSET" },
  { code: "1050", name: "Land debtors", type: "ASSET" },
  { code: "1060", name: "Fixed assets (net book value)", type: "ASSET" },
  { code: "2010", name: "Provision for ASF", type: "LIABILITY" },
  { code: "2020", name: "Provision for Dividend", type: "LIABILITY" },
  { code: "2030", name: "Provision for Honorarium", type: "LIABILITY" },
  { code: "2040", name: "Provision for Meeting expenses", type: "LIABILITY" },
  { code: "3010", name: "Members' ordinary savings", type: "EQUITY" },
  { code: "3020", name: "Members' special savings", type: "EQUITY" },
  { code: "3030", name: "Land deposit", type: "EQUITY" },
  { code: "3040", name: "Reserve fund", type: "EQUITY" },
  { code: "3050", name: "Education fund", type: "EQUITY" },
  { code: "4010", name: "Sales of commodities", type: "INCOME" },
  { code: "4020", name: "Interest on loans- normal", type: "INCOME" },
  { code: "4030", name: "Interest on loans- land", type: "INCOME" },
  { code: "4090", name: "Other income", type: "INCOME" },
  { code: "5010", name: "Purchases of commodities", type: "EXPENSE" },
  { code: "5090", name: "Other expense", type: "EXPENSE" },
];

/** skipDuplicates (not a count-then-createMany check) so this is safe to call concurrently —
 * several test workers (or requests) calling this against an empty table at the same moment must
 * not race: without it, two callers can both see count === 0 and both attempt the same inserts,
 * and whichever loses hits a unique-constraint error on `code` instead of a clean no-op. Only
 * works as a dedup check when organizationId is a real value, though — Postgres treats two NULLs
 * as distinct in the (organizationId, code) unique index (multi-org Phase 1, Stage A), so
 * skipDuplicates can never recognize an existing NULL-org row as a duplicate. The no-org branch
 * below (legacy/test-only ctx — every real caller today has a real ctx.organizationId) falls back
 * to a per-code find-then-create instead, accepting a small race under concurrent unscoped
 * callers that the organizationId branch above doesn't have. */
async function ensureDefaultAccounts(ctx?: Ctx) {
  if (ctx?.organizationId) {
    const organizationId = ctx.organizationId;
    await db.account.createMany({
      data: DEFAULT_ACCOUNTS.map((a) => ({ ...a, organizationId })),
      skipDuplicates: true,
    });
  } else {
    for (const a of DEFAULT_ACCOUNTS) {
      const existing = await db.account.findFirst({ where: { code: a.code, organizationId: null } });
      if (!existing) await db.account.create({ data: { ...a } });
    }
  }
}

/** Upsert a well-known account by code, scoped to ctx.organizationId when set. Prisma's generated
 * compound-unique input for (organizationId, code) requires a non-null organizationId, so an
 * unscoped caller (no ctx.organizationId — e.g. a background sweep's SYSTEM_CTX) falls back to a
 * plain find-then-create instead of a true upsert; harmless in practice since every current
 * caller of ensureFixedAssetAccounts/ensureAssetAcquisitionAccounts already has a real org ctx. */
async function upsertAccountByCode(tx: DbOrTx, a: { code: string; name: string; type: AccountType }, ctx?: Ctx) {
  const organizationId = ctx?.organizationId;
  if (organizationId) {
    await tx.account.upsert({
      where: { organizationId_code: { organizationId, code: a.code } },
      create: { ...a, organizationId },
      update: {},
    });
  } else {
    const existing = await tx.account.findFirst({ where: { code: a.code, organizationId: null } });
    if (!existing) await tx.account.create({ data: { ...a } });
  }
}

// Account codes the fixed-asset register posts to (acquisition, disposal, annual depreciation) —
// shared with fixedAssets.ts and financials.ts so the code string lives in exactly one place.
export const FIXED_ASSET_ACCOUNT_CODE = "1060"; // "Fixed assets (net book value)" — in DEFAULT_ACCOUNTS already
export const ACCUMULATED_DEPRECIATION_CODE = "1070";
export const LOAN_PAYABLE_CODE = "2050";
export const SUSPENSE_ACCOUNT_CODE = "2060"; // needs a FixedAsset.fundingSourceNote when used
export const DEFERRED_GRANT_INCOME_CODE = "2070";
export const MEMBERS_CAPITAL_CODE = "3060";
export const DISPOSAL_GAIN_LOSS_CODE = "4040";
export const DEPRECIATION_EXPENSE_CODE = "5020";
// Asset Acquisition & Member Ownership module — property bought for eventual resale to members
// gets inventory treatment here, never FIXED_ASSET_ACCOUNT_CODE's depreciation treatment above.
export const PROPERTY_HELD_FOR_SALE_CODE = "1080";
// Phase 3 (instalment collection): the receivable a unit converts into once its payment plan is
// generated, and the three income lines recognized at that same moment (margin, interest, and any
// admin charge — all upfront, not deferred across the life of the plan; see assetPayments.ts).
export const ASSET_INSTALMENT_RECEIVABLE_CODE = "1090";
export const ASSET_SALE_GAIN_CODE = "4050";
export const ASSET_INTEREST_INCOME_CODE = "4060";
export const ASSET_ADMIN_CHARGE_INCOME_CODE = "4070";
export const ASSET_LATE_PENALTY_INCOME_CODE = "4080";
export const ASSET_CANCELLATION_FEE_INCOME_CODE = "4090";

// Accounts the fixed-asset register needs (funding sources, the contra-asset/expense pair for
// depreciation, and the disposal gain/loss plug) — added after DEFAULT_ACCOUNTS already shipped,
// so `ensureDefaultAccounts`'s "only seed an empty table" rule can't be relied on to create them.
// Upserted by code instead, which is safe to call on every request.
const FIXED_ASSET_ACCOUNTS: { code: string; name: string; type: AccountType }[] = [
  { code: ACCUMULATED_DEPRECIATION_CODE, name: "Accumulated depreciation (contra-asset)", type: "ASSET" },
  { code: LOAN_PAYABLE_CODE, name: "Loan payable / borrowings", type: "LIABILITY" },
  { code: SUSPENSE_ACCOUNT_CODE, name: "Opening balance suspense (pending resolution)", type: "LIABILITY" },
  { code: DEFERRED_GRANT_INCOME_CODE, name: "Deferred grant income", type: "LIABILITY" },
  { code: MEMBERS_CAPITAL_CODE, name: "Members' capital / contribution", type: "EQUITY" },
  { code: DISPOSAL_GAIN_LOSS_CODE, name: "Gain/loss on disposal of fixed assets", type: "INCOME" },
  { code: DEPRECIATION_EXPENSE_CODE, name: "Depreciation expense", type: "EXPENSE" },
];

export async function ensureFixedAssetAccounts(tx: DbOrTx = db, ctx?: Ctx) {
  await ensureDefaultAccounts(ctx);
  for (const a of FIXED_ASSET_ACCOUNTS) {
    await upsertAccountByCode(tx, a, ctx);
  }
}

const ASSET_ACQUISITION_ACCOUNTS: { code: string; name: string; type: AccountType }[] = [
  { code: PROPERTY_HELD_FOR_SALE_CODE, name: "Property held for sale to members", type: "ASSET" },
  { code: ASSET_INSTALMENT_RECEIVABLE_CODE, name: "Instalment receivable from members", type: "ASSET" },
  { code: ASSET_SALE_GAIN_CODE, name: "Gain on sale of assets to members", type: "INCOME" },
  { code: ASSET_INTEREST_INCOME_CODE, name: "Interest income on asset instalment sales", type: "INCOME" },
  { code: ASSET_ADMIN_CHARGE_INCOME_CODE, name: "Administrative charges on asset sales", type: "INCOME" },
  { code: ASSET_LATE_PENALTY_INCOME_CODE, name: "Late penalty income on asset instalments", type: "INCOME" },
  { code: ASSET_CANCELLATION_FEE_INCOME_CODE, name: "Forfeited cancellation fee income on asset sales", type: "INCOME" },
];

export async function ensureAssetAcquisitionAccounts(tx: DbOrTx = db, ctx?: Ctx) {
  await ensureDefaultAccounts(ctx);
  for (const a of ASSET_ACQUISITION_ACCOUNTS) {
    await upsertAccountByCode(tx, a, ctx);
  }
}

/** Once a fiscal year at or after an entry's own year has an APPROVED financial-year close,
 * that year's published figures are final — an entry dated in or before it can no longer be
 * posted or voided. Mirrors fixedAssets.ts's assertNotLocked. */
async function assertNotLocked(entryDate: Date, tx: DbOrTx = db, ctx?: Ctx) {
  const lockingClose = await tx.financialYearClose.findFirst({
    where: { status: "APPROVED", year: { gte: entryDate.getUTCFullYear() }, ...orgScope(ctx) },
    orderBy: { year: "asc" },
  });
  if (lockingClose) {
    throw new Error(`Cannot post or void this entry — ${lockingClose.year}'s financial year close is already approved and would be affected.`);
  }
}

export async function listAccounts(ctx: Ctx) {
  requireView(ctx);
  await ensureDefaultAccounts(ctx);
  await ensureFixedAssetAccounts(db, ctx);
  return db.account.findMany({ where: { ...orgScope(ctx) }, orderBy: { code: "asc" } });
}

export async function createAccount(ctx: Ctx, input: { code: string; name: string; type: AccountType }) {
  requireManage(ctx);
  requireAdmin(ctx);
  await ensureDefaultAccounts(ctx);
  const code = input.code.trim();
  const name = input.name.trim();
  if (!code) throw new Error("Enter an account code.");
  if (!name) throw new Error("Enter an account name.");
  const account = await db.account.create({ data: { code, name, type: input.type, ...orgScope(ctx) } });
  await logAudit(ctx, { action: "LEDGER_ACCOUNT_CREATED", entityType: "Account", entityId: account.id, after: account });
  return account;
}

export async function deactivateAccount(ctx: Ctx, id: string) {
  requireManage(ctx);
  requireAdmin(ctx);
  const account = await db.account.update({ where: { id, ...orgScope(ctx) }, data: { isActive: false } });
  await logAudit(ctx, { action: "LEDGER_ACCOUNT_DEACTIVATED", entityType: "Account", entityId: id, after: account });
  return account;
}

export interface JournalEntryLineInput {
  accountId: string;
  debit: number;
  credit: number;
}

export async function postJournalEntry(
  ctx: Ctx,
  input: { entryDate: string | Date; reference?: string; memo: string; lines: JournalEntryLineInput[] },
  tx: DbOrTx = db,
) {
  requireManage(ctx);
  if (tx === db) await ensureDefaultAccounts(ctx);
  const memo = input.memo.trim();
  if (!memo) throw new Error("Enter a memo for this entry.");
  if (input.lines.length < 2) throw new Error("A journal entry needs at least two lines.");

  for (const line of input.lines) {
    const debit = round2(num(line.debit));
    const credit = round2(num(line.credit));
    if (debit > 0 && credit > 0) throw new Error("A line cannot have both a debit and a credit amount.");
    if (debit === 0 && credit === 0) throw new Error("Each line needs either a debit or a credit amount.");
  }
  const totalDebit = round2(input.lines.reduce((a, l) => a + num(l.debit), 0));
  const totalCredit = round2(input.lines.reduce((a, l) => a + num(l.credit), 0));
  if (totalDebit !== totalCredit) throw new Error(`This entry doesn't balance — debits (${totalDebit}) must equal credits (${totalCredit}).`);

  const entryDate = new Date(input.entryDate);
  await assertNotLocked(entryDate, tx, ctx);

  const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
  const accounts = await tx.account.findMany({ where: { id: { in: accountIds }, ...orgScope(ctx) } });
  if (accounts.length !== accountIds.length) throw new Error("One or more accounts could not be found.");
  if (accounts.some((a) => !a.isActive)) throw new Error("One or more accounts are inactive and can no longer be posted to.");

  const entry = await tx.journalEntry.create({
    data: {
      entryDate,
      reference: input.reference?.trim() || null,
      memo,
      postedById: ctx.userId,
      postedByName: ctx.name,
      ...orgScope(ctx),
      lines: {
        create: input.lines.map((l) => ({
          accountId: l.accountId,
          debit: round2(num(l.debit)),
          credit: round2(num(l.credit)),
          ...orgScope(ctx),
        })),
      },
    },
    include: { lines: true },
  });
  await logAudit(ctx, { action: "LEDGER_ENTRY_POSTED", entityType: "JournalEntry", entityId: entry.id, after: entry });
  return entry;
}

export async function voidJournalEntry(ctx: Ctx, id: string, reason: string, tx: DbOrTx = db) {
  requireManage(ctx);
  const voidReason = reason.trim();
  if (!voidReason) throw new Error("Explain why this entry is being voided.");
  const entry = await tx.journalEntry.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (entry.voidedAt) throw new Error("This entry is already voided.");
  await assertNotLocked(entry.entryDate, tx, ctx);

  const updated = await tx.journalEntry.update({
    where: { id, ...orgScope(ctx) },
    data: { voidedAt: new Date(), voidedById: ctx.userId, voidReason },
  });
  await logAudit(ctx, { action: "LEDGER_ENTRY_VOIDED", entityType: "JournalEntry", entityId: id, before: entry, after: updated });
  return updated;
}

export async function listJournalEntries(ctx: Ctx, opts: { year?: number } = {}) {
  requireView(ctx);
  await ensureDefaultAccounts(ctx);
  return db.journalEntry.findMany({
    where: {
      ...(opts.year
        ? { entryDate: { gte: new Date(Date.UTC(opts.year, 0, 1)), lt: new Date(Date.UTC(opts.year + 1, 0, 1)) } }
        : {}),
      ...orgScope(ctx),
    },
    include: { lines: { include: { account: true } } },
    orderBy: { entryDate: "desc" },
  });
}

export async function getJournalEntry(ctx: Ctx, id: string) {
  requireView(ctx);
  return db.journalEntry.findUniqueOrThrow({
    where: { id, ...orgScope(ctx) },
    include: { lines: { include: { account: true } } },
  });
}

export interface LedgerTrialBalanceLine {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  debit: number;
  credit: number;
}

export async function getLedgerTrialBalance(ctx: Ctx, opts: { asOf?: Date } = {}) {
  requireView(ctx);
  await ensureDefaultAccounts(ctx);
  const asOf = opts.asOf ?? new Date();
  const lines = await db.journalEntryLine.findMany({
    where: { journalEntry: { voidedAt: null, entryDate: { lte: asOf }, ...orgScope(ctx) }, ...orgScope(ctx) },
    include: { account: true },
  });

  const byAccount = new Map<string, LedgerTrialBalanceLine>();
  for (const line of lines) {
    const existing = byAccount.get(line.accountId) ?? {
      accountId: line.accountId,
      code: line.account.code,
      name: line.account.name,
      type: line.account.type,
      debit: 0,
      credit: 0,
    };
    existing.debit = round2(existing.debit + num(line.debit));
    existing.credit = round2(existing.credit + num(line.credit));
    byAccount.set(line.accountId, existing);
  }

  const accountLines = [...byAccount.values()].sort((a, b) => a.code.localeCompare(b.code));
  const totalDebit = round2(accountLines.reduce((a, l) => a + l.debit, 0));
  const totalCredit = round2(accountLines.reduce((a, l) => a + l.credit, 0));
  return { asOf, lines: accountLines, totalDebit, totalCredit };
}
