"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  saveYearCloseAction,
  approveYearCloseAction,
  addExpenseAction,
  deleteExpenseAction,
  createBankAccountAction,
  setBankAccountBalanceAction,
  setLegacyFundOpeningBalancesAction,
} from "@/app/actions/financials";
import { naira } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function YearCloseScalarsForm({
  year,
  initial,
  status,
  showPriorYearOverride,
}: {
  year: number;
  initial: Record<string, number | null | undefined>;
  status?: "DRAFT" | "APPROVED";
  showPriorYearOverride: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const locked = status === "APPROVED";

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const num = (name: string) => Number(fd.get(name) || 0);
    const optNum = (name: string) => {
      const v = fd.get(name);
      return v === "" || v == null ? null : Number(v);
    };
    startTransition(async () => {
      const r = await saveYearCloseAction({
        year,
        salesOfCommodities: num("salesOfCommodities"),
        purchasesOfCommodities: num("purchasesOfCommodities"),
        closingStock: num("closingStock"),
        landLoanBalance: num("landLoanBalance"),
        landInterestIncome: num("landInterestIncome"),
        landDepositBalance: num("landDepositBalance"),
        otherLoanBalance: num("otherLoanBalance"),
        membersSpecialSavingsBalance: num("membersSpecialSavingsBalance"),
        priorYearSavingsOpening: optNum("priorYearSavingsOpening"),
        priorYearSavingsEnd: optNum("priorYearSavingsEnd"),
        priorYearSavingsWithdrawals: optNum("priorYearSavingsWithdrawals"),
        priorYearLoansOpening: optNum("priorYearLoansOpening"),
        priorYearLoansGranted: optNum("priorYearLoansGranted"),
        priorYearLoansEnd: optNum("priorYearLoansEnd"),
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function onApprove() {
    setError(null);
    startTransition(async () => {
      const r = await approveYearCloseAction(year);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Year-end close — {year}</CardTitle>
        {status && <StatusBadge status={status} />}
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <p className="text-sm text-muted-foreground">
          The handful of figures coopms has no live source for: a wholesale trading operation distinct from member credit sales, and a
          few lump totals (land sub-scheme, an &quot;ex&quot; loan balance, members&apos; special savings) that this cooperative&apos;s
          own records track only as totals, with no per-member breakdown.
        </p>
        <form onSubmit={onSubmit} className="space-y-4">
          <fieldset disabled={locked || pending} className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Trading Account</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="Sales of commodities (₦)">
                  <Input name="salesOfCommodities" type="number" step="0.01" min="0" defaultValue={initial.salesOfCommodities ?? ""} />
                </Field>
                <Field label="Purchases of commodities (₦)">
                  <Input name="purchasesOfCommodities" type="number" step="0.01" min="0" defaultValue={initial.purchasesOfCommodities ?? ""} />
                </Field>
                <Field label="Closing stock (₦)">
                  <Input name="closingStock" type="number" step="0.01" min="0" defaultValue={initial.closingStock ?? ""} />
                </Field>
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Land sub-scheme &amp; other lump totals</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="Land debtors / loan balance (₦)">
                  <Input name="landLoanBalance" type="number" step="0.01" min="0" defaultValue={initial.landLoanBalance ?? ""} />
                </Field>
                <Field label="Interest on loans — land (₦)">
                  <Input name="landInterestIncome" type="number" step="0.01" min="0" defaultValue={initial.landInterestIncome ?? ""} />
                </Field>
                <Field label="Land deposit (₦)">
                  <Input name="landDepositBalance" type="number" step="0.01" min="0" defaultValue={initial.landDepositBalance ?? ""} />
                </Field>
                <Field label="Other loan balance (&quot;ex&quot;) (₦)">
                  <Input name="otherLoanBalance" type="number" step="0.01" min="0" defaultValue={initial.otherLoanBalance ?? ""} />
                </Field>
                <Field label="Members' special savings (₦)">
                  <Input name="membersSpecialSavingsBalance" type="number" step="0.01" min="0" defaultValue={initial.membersSpecialSavingsBalance ?? ""} />
                </Field>
              </div>
            </div>
            {showPriorYearOverride && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                  Prior year&apos;s closing figures (one-time — {year - 1} has no close of its own in coopms yet)
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Field label="Savings — balance to begin">
                    <Input name="priorYearSavingsOpening" type="number" step="0.01" defaultValue={initial.priorYearSavingsOpening ?? ""} />
                  </Field>
                  <Field label="Savings — balance to end">
                    <Input name="priorYearSavingsEnd" type="number" step="0.01" defaultValue={initial.priorYearSavingsEnd ?? ""} />
                  </Field>
                  <Field label="Savings — withdrawals during year">
                    <Input name="priorYearSavingsWithdrawals" type="number" step="0.01" defaultValue={initial.priorYearSavingsWithdrawals ?? ""} />
                  </Field>
                  <Field label="Loans — balance to begin">
                    <Input name="priorYearLoansOpening" type="number" step="0.01" defaultValue={initial.priorYearLoansOpening ?? ""} />
                  </Field>
                  <Field label="Loans — granted during year">
                    <Input name="priorYearLoansGranted" type="number" step="0.01" defaultValue={initial.priorYearLoansGranted ?? ""} />
                  </Field>
                  <Field label="Loans — balance to end">
                    <Input name="priorYearLoansEnd" type="number" step="0.01" defaultValue={initial.priorYearLoansEnd ?? ""} />
                  </Field>
                </div>
              </div>
            )}
            <Button type="submit" disabled={pending}>
              Save draft
            </Button>
          </fieldset>
        </form>
        {!locked && status === "DRAFT" && (
          <Button variant="success" onClick={onApprove} disabled={pending}>
            Approve &amp; lock {year}
          </Button>
        )}
        {locked && <p className="text-xs text-amber-700">{year} is approved and locked — no further edits.</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

export function LegacyFundBalancesForm({
  legacyReserveFundOpeningBalance,
  legacyEducationFundOpeningBalance,
}: {
  legacyReserveFundOpeningBalance: number;
  legacyEducationFundOpeningBalance: number;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const r = await setLegacyFundOpeningBalancesAction(Number(fd.get("reserve") || 0), Number(fd.get("education") || 0));
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reserve &amp; Education fund — opening balances</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <p className="text-sm text-muted-foreground">
          Set once, for whatever year this feature goes live — the cumulative balances carried forward from before this cooperative
          adopted coopms. Every later year&apos;s closing balance is this plus that year&apos;s own approved dividend-declaration
          appropriation.
        </p>
        <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
          <Field label="Reserve fund opening balance (₦)">
            <Input name="reserve" type="number" step="0.01" min="0" defaultValue={legacyReserveFundOpeningBalance} className="w-48" />
          </Field>
          <Field label="Education fund opening balance (₦)">
            <Input name="education" type="number" step="0.01" min="0" defaultValue={legacyEducationFundOpeningBalance} className="w-48" />
          </Field>
          <Button type="submit" disabled={pending}>
            Save
          </Button>
        </form>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

export function ExpensesForm({ year, expenses }: { year: number; expenses: { id: string; label: string; amount: number }[] }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await addExpenseAction(year, label, Number(amount));
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setLabel("");
      setAmount("");
      router.refresh();
    });
  }

  function onDelete(id: string) {
    startTransition(async () => {
      await deleteExpenseAction(id);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Expenses — {year}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <form onSubmit={onAdd} className="flex flex-wrap items-end gap-2">
          <Field label="Label">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} className="w-56" required />
          </Field>
          <Field label="Amount (₦)">
            <Input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-40" required />
          </Field>
          <Button type="submit" variant="outline" disabled={pending}>
            Add
          </Button>
        </form>
        <Table>
          <THead>
            <TR>
              <TH>Label</TH>
              <TH>Amount</TH>
              <TH />
            </TR>
          </THead>
          <TBody>
            {expenses.map((e) => (
              <TR key={e.id}>
                <TD>{e.label}</TD>
                <TD>{naira(e.amount)}</TD>
                <TD>
                  <Button variant="ghost" size="sm" onClick={() => onDelete(e.id)} disabled={pending}>
                    Remove
                  </Button>
                </TD>
              </TR>
            ))}
            {expenses.length === 0 && (
              <TR>
                <TD colSpan={3} className="py-4 text-center text-muted-foreground">
                  No expenses recorded for {year} yet.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

export function BankBalancesForm({
  year,
  accounts,
}: {
  year: number;
  accounts: { bankAccountId: string; name: string; balance: number }[];
}) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onCreateAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await createBankAccountAction(newName);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setNewName("");
      router.refresh();
    });
  }

  function onSaveBalance(bankAccountId: string, value: string) {
    setError(null);
    startTransition(async () => {
      const r = await setBankAccountBalanceAction(bankAccountId, year, Number(value || 0));
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Bank balances — {year}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <p className="text-sm text-muted-foreground">The cooperative&apos;s own cash position — coopms tracks members&apos; flows only, never this.</p>
        <Table>
          <THead>
            <TR>
              <TH>Account</TH>
              <TH>Balance as at {year} year-end</TH>
              <TH />
            </TR>
          </THead>
          <TBody>
            {accounts.map((a) => (
              <BankBalanceRow key={a.bankAccountId} account={a} onSave={onSaveBalance} disabled={pending} />
            ))}
            {accounts.length === 0 && (
              <TR>
                <TD colSpan={3} className="py-4 text-center text-muted-foreground">
                  No bank accounts yet.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
        <form onSubmit={onCreateAccount} className="flex items-end gap-2">
          <Field label="New bank account name">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} className="w-56" required />
          </Field>
          <Button type="submit" variant="outline" disabled={pending}>
            Add account
          </Button>
        </form>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

function BankBalanceRow({
  account,
  onSave,
  disabled,
}: {
  account: { bankAccountId: string; name: string; balance: number };
  onSave: (id: string, value: string) => void;
  disabled: boolean;
}) {
  const [value, setValue] = useState(String(account.balance || ""));
  return (
    <TR>
      <TD>{account.name}</TD>
      <TD>
        <Input type="number" step="0.01" min="0" value={value} onChange={(e) => setValue(e.target.value)} className="w-40" />
      </TD>
      <TD>
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onSave(account.bankAccountId, value)}>
          Save
        </Button>
      </TD>
    </TR>
  );
}
