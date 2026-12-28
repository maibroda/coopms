"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { postJournalEntryAction, voidJournalEntryAction, createAccountAction, deactivateAccountAction } from "@/app/actions/ledger";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import type { AccountType } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export interface AccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
}

interface Row {
  accountId: string;
  side: "debit" | "credit";
  amount: string;
}

export function PostEntryForm({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter();
  const active = accounts.filter((a) => a.isActive);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [memo, setMemo] = useState("");
  const [rows, setRows] = useState<Row[]>([
    { accountId: active[0]?.id ?? "", side: "debit", amount: "" },
    { accountId: active[0]?.id ?? "", side: "credit", amount: "" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const totalDebit = rows.filter((r) => r.side === "debit").reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const totalCredit = rows.filter((r) => r.side === "credit").reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const balanced = rows.length >= 2 && totalDebit === totalCredit && totalDebit > 0;

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const lines = rows.map((r) => ({
        accountId: r.accountId,
        debit: r.side === "debit" ? Number(r.amount) || 0 : 0,
        credit: r.side === "credit" ? Number(r.amount) || 0 : 0,
      }));
      const result = await postJournalEntryAction(entryDate, reference, memo, lines);
      if (!result.ok) return setError(result.error ?? "Something went wrong.");
      setReference("");
      setMemo("");
      setRows([
        { accountId: active[0]?.id ?? "", side: "debit", amount: "" },
        { accountId: active[0]?.id ?? "", side: "credit", amount: "" },
      ]);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Post a journal entry</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required />
            </Field>
            <Field label="Reference (optional)">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>
          <Field label="Memo">
            <Textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={2} required />
          </Field>

          <div className="space-y-2">
            {rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[2fr_1fr_1fr_auto] items-end gap-2">
                <Field label="Account">
                  <Select value={row.accountId} onChange={(e) => updateRow(i, { accountId: e.target.value })} required>
                    {active.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Debit/Credit">
                  <Select value={row.side} onChange={(e) => updateRow(i, { side: e.target.value as Row["side"] })}>
                    <option value="debit">Debit</option>
                    <option value="credit">Credit</option>
                  </Select>
                </Field>
                <Field label="Amount">
                  <Input type="number" step="0.01" min="0" value={row.amount} onChange={(e) => updateRow(i, { amount: e.target.value })} required />
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={rows.length <= 2}
                  onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, { accountId: active[0]?.id ?? "", side: "debit", amount: "" }])}>
              Add line
            </Button>
            <p className={`text-sm ${balanced ? "text-muted-foreground" : "text-destructive"}`}>
              Debit {naira(totalDebit)} · Credit {naira(totalCredit)}
              {!balanced && " — not balanced"}
            </p>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" variant="outline" disabled={pending}>
            Post entry
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export interface JournalEntryView {
  id: string;
  entryDate: string | Date;
  reference: string | null;
  memo: string;
  postedByName: string;
  voidedAt: string | Date | null;
  voidReason: string | null;
  lines: { id: string; debit: number; credit: number; account: { code: string; name: string } }[];
}

export function JournalEntryList({ entries, canManage }: { entries: JournalEntryView[]; canManage: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onVoid(id: string) {
    setError(null);
    startTransition(async () => {
      const r = await voidJournalEntryAction(id, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setReasonFor(null);
      setReason("");
      router.refresh();
    });
  }

  if (entries.length === 0) return <p className="text-sm text-muted-foreground">No journal entries yet.</p>;

  return (
    <div className="space-y-3">
      {entries.map((e) => (
        <Card key={e.id}>
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium">{e.memo}</p>
                <p className="text-xs text-muted-foreground">
                  {fmtDate(e.entryDate)} {e.reference && <>· Ref {e.reference}</>} · Posted by {e.postedByName}
                </p>
              </div>
              {e.voidedAt ? <Badge tone="red">VOIDED</Badge> : canManage && (
                reasonFor === e.id ? (
                  <div className="flex items-center gap-2">
                    <Input value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="Reason" className="h-8 w-40 text-xs" />
                    <Button size="sm" variant="outline" disabled={pending || !reason.trim()} onClick={() => onVoid(e.id)}>
                      Confirm void
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setReasonFor(e.id)}>
                    Void
                  </Button>
                )
              )}
            </div>
            {e.voidedAt && <p className="mt-1 text-xs text-muted-foreground">Voided: {e.voidReason}</p>}
            <table className="mt-3 w-full border-t pt-2 text-sm">
              <tbody>
                {e.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-0.5 pr-4">
                      {l.account.code} — {l.account.name}
                    </td>
                    <td className="py-0.5 pr-4 text-right">{l.debit > 0 ? naira(l.debit) : ""}</td>
                    <td className="py-0.5 text-right">{l.credit > 0 ? naira(l.credit) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ))}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export function AccountManager({ accounts, canManage }: { accounts: AccountOption[]; canManage: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("ASSET");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await createAccountAction(code, name, type);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setCode("");
      setName("");
      router.refresh();
    });
  }

  function onDeactivate(id: string) {
    startTransition(async () => {
      await deactivateAccountAction(id);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle>Add account</CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            <form onSubmit={onAdd} className="grid grid-cols-4 items-end gap-2">
              <Field label="Code">
                <Input value={code} onChange={(e) => setCode(e.target.value)} required />
              </Field>
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </Field>
              <Field label="Type">
                <Select value={type} onChange={(e) => setType(e.target.value as AccountType)}>
                  <option value="ASSET">Asset</option>
                  <option value="LIABILITY">Liability</option>
                  <option value="EQUITY">Equity</option>
                  <option value="INCOME">Income</option>
                  <option value="EXPENSE">Expense</option>
                </Select>
              </Field>
              <Button type="submit" variant="outline" disabled={pending}>
                Add
              </Button>
            </form>
            {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Chart of accounts</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Code</TH>
              <TH>Name</TH>
              <TH>Type</TH>
              <TH>Status</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {accounts.map((a) => (
              <TR key={a.id}>
                <TD>{a.code}</TD>
                <TD>{a.name}</TD>
                <TD>{a.type}</TD>
                <TD>{a.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Inactive</Badge>}</TD>
                <TD>
                  {canManage && a.isActive && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => onDeactivate(a.id)}>
                      Deactivate
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
