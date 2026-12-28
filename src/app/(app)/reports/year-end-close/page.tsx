import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getYearClose, listExpenses, getBankBalances } from "@/lib/services/financials";
import { getSettings } from "@/lib/services/settings";
import { num } from "@/lib/money";
import {
  YearCloseScalarsForm,
  LegacyFundBalancesForm,
  ExpensesForm,
  BankBalancesForm,
} from "@/components/forms/year-close-forms";

export default async function YearEndClosePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const [close, expenses, bankBalances, settings] = await Promise.all([
    getYearClose(ctx, year),
    listExpenses(ctx, year),
    getBankBalances(ctx, year),
    getSettings(),
  ]);

  const canManage = can(ctx.role, "dividend.manage");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Year-end financial close</h1>
          <p className="text-sm text-muted-foreground">
            Enter once, after year-end — the Trial Balance, Profit or Loss, Statement of Financial Position and Comparative Analysis all
            compute automatically from this plus coopms&apos;s own live savings/loan/sales data.
          </p>
        </div>
        <form className="flex items-end gap-2">
          <label className="space-y-1 text-xs font-medium text-foreground/80">
            Financial year
            <input
              type="number"
              name="year"
              defaultValue={year}
              className="mt-1 flex h-9 w-28 rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-soft"
            />
          </label>
          <button type="submit" className="h-9 rounded-lg border border-input bg-card px-4 text-sm font-medium hover:bg-accent">
            Go
          </button>
        </form>
      </div>

      {!canManage && (
        <p className="text-sm text-muted-foreground">
          You can view this year&apos;s close — only an Admin can enter or approve it.
        </p>
      )}

      <LegacyFundBalancesForm
        legacyReserveFundOpeningBalance={settings.legacyReserveFundOpeningBalance}
        legacyEducationFundOpeningBalance={settings.legacyEducationFundOpeningBalance}
      />

      <YearCloseScalarsForm
        year={year}
        status={close?.status}
        showPriorYearOverride={true}
        initial={{
          salesOfCommodities: close ? num(close.salesOfCommodities) : null,
          purchasesOfCommodities: close ? num(close.purchasesOfCommodities) : null,
          closingStock: close ? num(close.closingStock) : null,
          landLoanBalance: close ? num(close.landLoanBalance) : null,
          landInterestIncome: close ? num(close.landInterestIncome) : null,
          landDepositBalance: close ? num(close.landDepositBalance) : null,
          otherLoanBalance: close ? num(close.otherLoanBalance) : null,
          membersSpecialSavingsBalance: close ? num(close.membersSpecialSavingsBalance) : null,
          priorYearSavingsOpening: close?.priorYearSavingsOpening != null ? num(close.priorYearSavingsOpening) : null,
          priorYearSavingsEnd: close?.priorYearSavingsEnd != null ? num(close.priorYearSavingsEnd) : null,
          priorYearSavingsWithdrawals: close?.priorYearSavingsWithdrawals != null ? num(close.priorYearSavingsWithdrawals) : null,
          priorYearLoansOpening: close?.priorYearLoansOpening != null ? num(close.priorYearLoansOpening) : null,
          priorYearLoansGranted: close?.priorYearLoansGranted != null ? num(close.priorYearLoansGranted) : null,
          priorYearLoansEnd: close?.priorYearLoansEnd != null ? num(close.priorYearLoansEnd) : null,
        }}
      />

      <ExpensesForm year={year} expenses={expenses.map((e) => ({ id: e.id, label: e.label, amount: num(e.amount) }))} />

      <BankBalancesForm year={year} accounts={bankBalances} />
    </div>
  );
}
