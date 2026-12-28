"use client";
import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createFixedAssetAction, deleteFixedAssetAction, disposeFixedAssetAction } from "@/app/actions/fixedAssets";
import { naira } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";

// Must match SUSPENSE_ACCOUNT_CODE in src/lib/services/ledger.ts — kept as a literal here since a
// client component can't import that server-only module (it pulls in the Prisma client).
const SUSPENSE_ACCOUNT_CODE = "2060";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export interface FixedAssetRowView {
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

export interface AccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

export function FixedAssetRegister({
  year,
  rows,
  canManage,
  accounts,
}: {
  year: number;
  rows: FixedAssetRowView[];
  canManage: boolean;
  accounts: AccountOption[];
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState("");
  const [acquisitionDate, setAcquisitionDate] = useState(`${year}-01-01`);
  const [cost, setCost] = useState("");
  const [salvageValue, setSalvageValue] = useState("0");
  const [method, setMethod] = useState<"STRAIGHT_LINE" | "REDUCING_BALANCE">("STRAIGHT_LINE");
  const [usefulLifeYears, setUsefulLifeYears] = useState("");
  const [depreciationRatePercent, setDepreciationRatePercent] = useState("");
  const [fundingSourceAccountId, setFundingSourceAccountId] = useState("");
  const [fundingSourceNote, setFundingSourceNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [disposingId, setDisposingId] = useState<string | null>(null);
  const [disposalDate, setDisposalDate] = useState(`${year}-12-31`);
  const [proceeds, setProceeds] = useState("0");
  const [proceedsAccountId, setProceedsAccountId] = useState("");

  const fundingAccounts = accounts.filter((a) => a.type !== "INCOME" && a.type !== "EXPENSE");
  const isSuspense = accounts.find((a) => a.id === fundingSourceAccountId)?.code === SUSPENSE_ACCOUNT_CODE;

  function onAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await createFixedAssetAction({
        label,
        category: category || undefined,
        acquisitionDate,
        cost: Number(cost),
        salvageValue: Number(salvageValue || 0),
        depreciationMethod: method,
        usefulLifeYears: method === "STRAIGHT_LINE" ? Number(usefulLifeYears) : null,
        depreciationRatePercent: method === "REDUCING_BALANCE" ? Number(depreciationRatePercent) : null,
        fundingSourceAccountId,
        fundingSourceNote: fundingSourceNote || undefined,
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setLabel("");
      setCategory("");
      setCost("");
      setSalvageValue("0");
      setUsefulLifeYears("");
      setDepreciationRatePercent("");
      setFundingSourceAccountId("");
      setFundingSourceNote("");
      router.refresh();
    });
  }

  function onDelete(id: string) {
    setError(null);
    startTransition(async () => {
      const r = await deleteFixedAssetAction(id);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function onDispose(e: React.FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await disposeFixedAssetAction(id, { disposalDate, proceeds: Number(proceeds || 0), proceedsAccountId });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setDisposingId(null);
      setProceeds("0");
      setProceedsAccountId("");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fixed asset register — {year}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        {canManage && (
          <form onSubmit={onAdd} className="flex flex-wrap items-end gap-2">
            <Field label="Label">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} className="w-44" required />
            </Field>
            <Field label="Category (optional)">
              <Input value={category} onChange={(e) => setCategory(e.target.value)} className="w-36" />
            </Field>
            <Field label="Acquisition date">
              <Input type="date" value={acquisitionDate} onChange={(e) => setAcquisitionDate(e.target.value)} className="w-40" required />
            </Field>
            <Field label="Cost (₦)">
              <Input type="number" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} className="w-32" required />
            </Field>
            <Field label="Salvage value (₦)">
              <Input type="number" step="0.01" min="0" value={salvageValue} onChange={(e) => setSalvageValue(e.target.value)} className="w-32" />
            </Field>
            <Field label="Method">
              <Select value={method} onChange={(e) => setMethod(e.target.value as "STRAIGHT_LINE" | "REDUCING_BALANCE")} className="w-40">
                <option value="STRAIGHT_LINE">Straight-line</option>
                <option value="REDUCING_BALANCE">Reducing balance</option>
              </Select>
            </Field>
            {method === "STRAIGHT_LINE" ? (
              <Field label="Useful life (years)">
                <Input
                  type="number"
                  step="1"
                  min="1"
                  value={usefulLifeYears}
                  onChange={(e) => setUsefulLifeYears(e.target.value)}
                  className="w-28"
                  required
                />
              </Field>
            ) : (
              <Field label="Rate (%/yr)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={depreciationRatePercent}
                  onChange={(e) => setDepreciationRatePercent(e.target.value)}
                  className="w-28"
                  required
                />
              </Field>
            )}
            <Field label="Funding source">
              <Select value={fundingSourceAccountId} onChange={(e) => setFundingSourceAccountId(e.target.value)} className="w-56" required>
                <option value="">Select where the money came from…</option>
                {fundingAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            {isSuspense && (
              <Field label="Why is the source unknown?">
                <Textarea
                  value={fundingSourceNote}
                  onChange={(e) => setFundingSourceNote(e.target.value)}
                  className="w-64"
                  placeholder="Who will investigate and resolve this, and why"
                  required
                />
              </Field>
            )}
            <Button type="submit" variant="outline" disabled={pending}>
              Add
            </Button>
          </form>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Table>
          <THead>
            <TR>
              <TH>Label</TH>
              <TH>Category</TH>
              <TH>Status</TH>
              <TH>Funding source</TH>
              <TH>Cost</TH>
              <TH>Depreciation this year</TH>
              <TH>Accumulated depreciation</TH>
              <TH>Net book value</TH>
              {canManage && <TH />}
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <Fragment key={r.id}>
                <TR>
                  <TD>{r.label}</TD>
                  <TD>{r.category ?? "—"}</TD>
                  <TD>{r.status === "DISPOSED" ? "Disposed" : "Active"}</TD>
                  <TD>{r.fundingSourceAccountName ?? "—"}</TD>
                  <TD>{naira(r.cost)}</TD>
                  <TD>{naira(r.depreciationChargeThisYear)}</TD>
                  <TD>{naira(r.accumulatedDepreciation)}</TD>
                  <TD>{naira(r.netBookValue)}</TD>
                  {canManage && (
                    <TD className="space-x-2">
                      {r.status === "ACTIVE" &&
                        (r.acquisitionJournalEntryId ? (
                          <Button variant="ghost" size="sm" onClick={() => setDisposingId(disposingId === r.id ? null : r.id)} disabled={pending}>
                            Dispose
                          </Button>
                        ) : (
                          <Button variant="ghost" size="sm" onClick={() => onDelete(r.id)} disabled={pending}>
                            Remove
                          </Button>
                        ))}
                    </TD>
                  )}
                </TR>
                {disposingId === r.id && (
                  <TR>
                    <TD colSpan={canManage ? 9 : 8}>
                      <form onSubmit={(e) => onDispose(e, r.id)} className="flex flex-wrap items-end gap-2 py-2">
                        <Field label="Disposal date">
                          <Input type="date" value={disposalDate} onChange={(e) => setDisposalDate(e.target.value)} className="w-40" required />
                        </Field>
                        <Field label="Proceeds (₦)">
                          <Input type="number" step="0.01" min="0" value={proceeds} onChange={(e) => setProceeds(e.target.value)} className="w-32" />
                        </Field>
                        <Field label="Proceeds account">
                          <Select value={proceedsAccountId} onChange={(e) => setProceedsAccountId(e.target.value)} className="w-56" required>
                            <option value="">Where did the proceeds go?</option>
                            {fundingAccounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Button type="submit" variant="outline" disabled={pending}>
                          Confirm disposal
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setDisposingId(null)} disabled={pending}>
                          Cancel
                        </Button>
                      </form>
                    </TD>
                  </TR>
                )}
              </Fragment>
            ))}
            {rows.length === 0 && (
              <TR>
                <TD colSpan={canManage ? 9 : 8} className="py-6 text-center text-muted-foreground">
                  No fixed assets on the books for {year}.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </CardContent>
    </Card>
  );
}
