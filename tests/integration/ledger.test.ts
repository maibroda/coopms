import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import {
  listAccounts,
  createAccount,
  deactivateAccount,
  postJournalEntry,
  voidJournalEntry,
  listJournalEntries,
  getLedgerTrialBalance,
} from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

// Dedicated to this file's own entries — never the shared production codes ("1010", "4090", ...)
// that every other test file (and real usage) also posts to. postJournalEntry/getLedgerTrialBalance
// operate on the whole ledger, so an exact-sum assertion on a shared code would race against any
// test file running concurrently in its own vitest worker against the same database.
const BANK_CODE = "LEDGER-TEST-BANK";
const INCOME_CODE = "LEDGER-TEST-INCOME";
const SCRATCH_CODES = ["9999", "9002"]; // created ad hoc below, never posted to

describe("General Ledger / Chart of Accounts", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberCtx: Ctx;
  let bankAccountId: string;
  let incomeAccountId: string;

  async function deleteOwnAccounts() {
    const own = await db.account.findMany({ where: { code: { in: [BANK_CODE, INCOME_CODE, ...SCRATCH_CODES] } } });
    if (own.length === 0) return;
    await db.journalEntry.deleteMany({ where: { lines: { some: { accountId: { in: own.map((a) => a.id) } } } } });
    await db.account.deleteMany({ where: { id: { in: own.map((a) => a.id) } } });
  }

  beforeAll(async () => {
    await deleteOwnAccounts();
    await db.$transaction([
      // Exact year this file's own "once a year is closed" test creates below — not a >= range,
      // which would also catch sibling files using their own later test years (cash-flow.test.ts
      // uses 2079/2080/2090, fixedAssets-gl.test.ts uses 2073).
      db.financialYearClose.deleteMany({ where: { year: 2070 } }),
      db.user.deleteMany({ where: { email: { contains: "ledger-" } } }),
    ]);

    const admin = await createUser({ email: "ledger-admin@test.local", password: "Password123!", name: "Ledger Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "ledger-treasurer@test.local", password: "Password123!", name: "Ledger Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    const member = await createUser({ email: "ledger-member@test.local", password: "Password123!", name: "Ledger Member", role: "MEMBER" });
    memberCtx = { userId: member.id, role: "MEMBER", name: member.name, email: member.email };

    const bank = await createAccount(adminCtx, { code: BANK_CODE, name: "Ledger Test Bank", type: "ASSET" });
    bankAccountId = bank.id;
    const income = await createAccount(adminCtx, { code: INCOME_CODE, name: "Ledger Test Income", type: "INCOME" });
    incomeAccountId = income.id;
  });

  afterAll(async () => {
    await deleteOwnAccounts();
    await db.financialYearClose.deleteMany({ where: { year: 2070 } });
    await db.$disconnect();
  });

  it("lazily seeds the default chart of accounts exactly once", async () => {
    const first = await listAccounts(adminCtx);
    expect(first.length).toBeGreaterThan(0);
    const second = await listAccounts(adminCtx);
    expect(second.length).toBe(first.length);
  });

  it("posts a balanced entry successfully", async () => {
    const entry = await postJournalEntry(treasurerCtx, {
      entryDate: "2026-01-15",
      memo: "Misc donation received",
      lines: [
        { accountId: bankAccountId, debit: 5000, credit: 0 },
        { accountId: incomeAccountId, debit: 0, credit: 5000 },
      ],
    });
    expect(entry.lines).toHaveLength(2);
  });

  it("rejects an unbalanced entry, and a line with both or neither debit/credit set", async () => {
    await expect(
      postJournalEntry(treasurerCtx, {
        entryDate: "2026-01-16",
        memo: "Unbalanced",
        lines: [
          { accountId: bankAccountId, debit: 500, credit: 0 },
          { accountId: incomeAccountId, debit: 0, credit: 400 },
        ],
      }),
    ).rejects.toThrow(/balance/i);

    await expect(
      postJournalEntry(treasurerCtx, {
        entryDate: "2026-01-16",
        memo: "Both set",
        lines: [
          { accountId: bankAccountId, debit: 500, credit: 500 },
          { accountId: incomeAccountId, debit: 0, credit: 500 },
        ],
      }),
    ).rejects.toThrow(/both/i);

    await expect(
      postJournalEntry(treasurerCtx, {
        entryDate: "2026-01-16",
        memo: "Neither set",
        lines: [
          { accountId: bankAccountId, debit: 0, credit: 0 },
          { accountId: incomeAccountId, debit: 0, credit: 500 },
        ],
      }),
    ).rejects.toThrow(/debit or a credit/i);
  });

  it("rejects an entry referencing an inactive account", async () => {
    const inactive = await createAccount(adminCtx, { code: "9999", name: "To be deactivated", type: "EXPENSE" });
    await deactivateAccount(adminCtx, inactive.id);

    await expect(
      postJournalEntry(treasurerCtx, {
        entryDate: "2026-01-17",
        memo: "Posting to an inactive account",
        lines: [
          { accountId: bankAccountId, debit: 100, credit: 0 },
          { accountId: inactive.id, debit: 0, credit: 100 },
        ],
      }),
    ).rejects.toThrow(/inactive/i);
  });

  it("a MEMBER cannot post, and only an Admin can create or deactivate an account", async () => {
    await expect(
      postJournalEntry(memberCtx, {
        entryDate: "2026-01-18",
        memo: "Member trying to post",
        lines: [
          { accountId: bankAccountId, debit: 100, credit: 0 },
          { accountId: incomeAccountId, debit: 0, credit: 100 },
        ],
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(createAccount(treasurerCtx, { code: "9001", name: "Treasurer-created", type: "EXPENSE" })).rejects.toThrow(/Admin/i);
    const ok = await createAccount(adminCtx, { code: "9002", name: "Admin-created", type: "EXPENSE" });
    await expect(deactivateAccount(treasurerCtx, ok.id)).rejects.toThrow(/Admin/i);
  });

  it("once a year's FinancialYearClose is approved, posting or voiding an entry dated in or before it is refused", async () => {
    const entry = await postJournalEntry(treasurerCtx, {
      entryDate: "2070-06-01",
      memo: "Before the year is closed",
      lines: [
        { accountId: bankAccountId, debit: 50, credit: 0 },
        { accountId: incomeAccountId, debit: 0, credit: 50 },
      ],
    });

    await db.financialYearClose.create({ data: { year: 2070, closedById: adminCtx.userId, status: "APPROVED" } });

    await expect(
      postJournalEntry(treasurerCtx, {
        entryDate: "2070-06-02",
        memo: "After the year is closed",
        lines: [
          { accountId: bankAccountId, debit: 10, credit: 0 },
          { accountId: incomeAccountId, debit: 0, credit: 10 },
        ],
      }),
    ).rejects.toThrow(/already approved/i);

    await expect(voidJournalEntry(treasurerCtx, entry.id, "trying to void after close")).rejects.toThrow(/already approved/i);

    // An APPROVED close for 2070 would otherwise block every earlier-dated entry in later tests
    // (assertNotLocked matches any APPROVED year >= the entry's year) — clean it up here, not just in afterAll.
    await db.financialYearClose.deleteMany({ where: { year: 2070 } });
  });

  it("the GL trial balance sums posted entries by account, excludes voided ones, and always balances", async () => {
    // Scoped to this file's own two dedicated accounts, not every account in the ledger — safe to
    // run concurrently with every other test file's own postings on their own accounts.
    await db.journalEntry.deleteMany({ where: { lines: { some: { accountId: { in: [bankAccountId, incomeAccountId] } } } } });

    await postJournalEntry(treasurerCtx, {
      entryDate: "2026-03-01",
      memo: "Kept entry",
      lines: [
        { accountId: bankAccountId, debit: 1000, credit: 0 },
        { accountId: incomeAccountId, debit: 0, credit: 1000 },
      ],
    });
    const toVoid = await postJournalEntry(treasurerCtx, {
      entryDate: "2026-03-02",
      memo: "Voided entry",
      lines: [
        { accountId: bankAccountId, debit: 300, credit: 0 },
        { accountId: incomeAccountId, debit: 0, credit: 300 },
      ],
    });
    await voidJournalEntry(treasurerCtx, toVoid.id, "posted in error");

    const tb = await getLedgerTrialBalance(adminCtx);
    expect(tb.totalDebit).toBe(tb.totalCredit);
    const bankLine = tb.lines.find((l) => l.accountId === bankAccountId)!;
    expect(bankLine.debit).toBe(1000);
    const incomeLine = tb.lines.find((l) => l.accountId === incomeAccountId)!;
    expect(incomeLine.credit).toBe(1000);

    const entries = await listJournalEntries(adminCtx, { year: 2026 });
    expect(entries.find((e) => e.id === toVoid.id)?.voidedAt).toBeTruthy();
  });
});
