import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { listAccounts, listJournalEntries } from "@/lib/services/ledger";
import { num } from "@/lib/money";
import { PostEntryForm, JournalEntryList } from "@/components/forms/ledger-form";

export default async function GeneralLedgerPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("ledger.view");
  const { year } = await searchParams;
  const [accounts, entries] = await Promise.all([listAccounts(ctx), listJournalEntries(ctx, { year: year ? Number(year) : undefined })]);
  const canManage = can(ctx.role, "ledger.manage");

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">General Ledger</h1>
          <p className="text-sm text-muted-foreground">
            A parallel, manual bookkeeping ledger for anything not already tracked elsewhere in coopms. It does not
            affect the Trial Balance, Profit or Loss, or Statement of Financial Position reports.
          </p>
        </div>
        <div className="flex gap-3 text-sm">
          <Link href="/reports/ledger/accounts" className="underline">
            Chart of accounts
          </Link>
          <Link href="/reports/ledger/trial-balance" className="underline">
            GL trial balance
          </Link>
        </div>
      </div>

      {canManage && (
        <PostEntryForm
          accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, isActive: a.isActive }))}
        />
      )}

      <JournalEntryList
        canManage={canManage}
        entries={entries.map((e) => ({
          id: e.id,
          entryDate: e.entryDate,
          reference: e.reference,
          memo: e.memo,
          postedByName: e.postedByName,
          voidedAt: e.voidedAt,
          voidReason: e.voidReason,
          lines: e.lines.map((l) => ({
            id: l.id,
            debit: num(l.debit),
            credit: num(l.credit),
            account: { code: l.account.code, name: l.account.name },
          })),
        }))}
      />
    </div>
  );
}
