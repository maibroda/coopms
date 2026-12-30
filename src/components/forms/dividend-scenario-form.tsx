"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createScenarioAction,
  updateScenarioAction,
  setScenarioActiveAction,
  deleteScenarioAction,
} from "@/app/actions/dividendScenarios";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Input, Label, Select } from "@/components/ui/input";
import type { DividendCalculationBasis, InactiveMemberTreatment, NewJoinerTreatment } from "@prisma/client";
import { naira } from "@/lib/money";

const BASIS_OPTIONS: { value: DividendCalculationBasis; label: string }[] = [
  { value: "SAVINGS_TOTAL", label: "Savings — total/closing eligible balance" },
  { value: "SAVINGS_CLOSING", label: "Savings — closing balance" },
  { value: "SAVINGS_AVERAGE", label: "Savings — average monthly balance" },
  { value: "SAVINGS_MONTHLY_AVG", label: "Savings — average monthly savings" },
  { value: "LOAN_REPAYMENT_TOTAL", label: "Loan repayments — total" },
  { value: "LOAN_REPAYMENT_PRINCIPAL", label: "Loan repayments — principal only" },
  { value: "LOAN_REPAYMENT_INTEREST", label: "Loan repayments — interest only" },
  { value: "SHARE_CAPITAL_TOTAL", label: "Share capital — total/closing eligible balance" },
  { value: "SHARE_CAPITAL_CLOSING", label: "Share capital — closing balance" },
  { value: "SHARE_CAPITAL_AVERAGE", label: "Share capital — average monthly balance" },
  { value: "SHARE_CAPITAL_MONTHLY_AVG", label: "Share capital — average monthly contribution" },
];

interface ScenarioRow {
  id: string;
  key: string;
  label: string;
  isActive: boolean;
  percentage: unknown;
  calculationBasis: DividendCalculationBasis;
  minQualifyingBalance: unknown;
  inactiveMemberTreatment: InactiveMemberTreatment;
  newJoinerTreatment: NewJoinerTreatment;
}

function ScenarioRowEditor({ scenario, onDraftChange }: { scenario: ScenarioRow; onDraftChange: (pct: number | null) => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(scenario.label);
  const [percentage, setPercentage] = useState(String(Number(scenario.percentage) * 100));
  const [basis, setBasis] = useState<DividendCalculationBasis>(scenario.calculationBasis);

  function setPercentageAndDraft(v: string) {
    setPercentage(v);
    const n = Number(v);
    onDraftChange(v !== "" && Number.isFinite(n) ? n : 0);
  }

  function stopEditing() {
    setEditing(false);
    onDraftChange(null);
  }
  const [minBalance, setMinBalance] = useState(scenario.minQualifyingBalance != null ? String(Number(scenario.minQualifyingBalance)) : "");
  const [inactiveTreatment, setInactiveTreatment] = useState<InactiveMemberTreatment>(scenario.inactiveMemberTreatment);
  const [newJoinerTreatment, setNewJoinerTreatment] = useState<NewJoinerTreatment>(scenario.newJoinerTreatment);

  function save() {
    setError(null);
    startTransition(async () => {
      const r = await updateScenarioAction(scenario.id, {
        label,
        percentage: Number(percentage) / 100,
        calculationBasis: basis,
        minQualifyingBalance: minBalance ? Number(minBalance) : undefined,
        inactiveMemberTreatment: inactiveTreatment,
        newJoinerTreatment,
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      stopEditing();
      router.refresh();
    });
  }

  function toggleActive() {
    startTransition(async () => {
      const r = await setScenarioActiveAction(scenario.id, !scenario.isActive);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function remove() {
    if (!confirm(`Delete scenario "${scenario.label}"? This only works if it has never been used in a declaration.`)) return;
    startTransition(async () => {
      const r = await deleteScenarioAction(scenario.id);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (editing) {
    return (
      <TR>
        <TD colSpan={6}>
          <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-6">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" />
            <Input type="number" value={percentage} onChange={(e) => setPercentageAndDraft(e.target.value)} placeholder="%" />
            <Select value={basis} onChange={(e) => setBasis(e.target.value as DividendCalculationBasis)}>
              {BASIS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <Input type="number" value={minBalance} onChange={(e) => setMinBalance(e.target.value)} placeholder="Min qualifying balance (₦)" />
            <Select value={inactiveTreatment} onChange={(e) => setInactiveTreatment(e.target.value as InactiveMemberTreatment)}>
              <option value="EXCLUDE">Exclude inactive members</option>
              <option value="INCLUDE">Include inactive members</option>
            </Select>
            <Select value={newJoinerTreatment} onChange={(e) => setNewJoinerTreatment(e.target.value as NewJoinerTreatment)}>
              <option value="PRORATE">Prorate new joiners</option>
              <option value="FULL">Full year for new joiners</option>
              <option value="EXCLUDE">Exclude new joiners</option>
            </Select>
          </div>
          <div className="flex items-center gap-2 p-2">
            <Button size="sm" disabled={pending} onClick={save}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={stopEditing}>
              Cancel
            </Button>
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
        </TD>
      </TR>
    );
  }

  return (
    <TR>
      <TD>{scenario.label}</TD>
      <TD>{(Number(scenario.percentage) * 100).toFixed(2)}%</TD>
      <TD>{BASIS_OPTIONS.find((o) => o.value === scenario.calculationBasis)?.label ?? scenario.calculationBasis}</TD>
      <TD>{scenario.minQualifyingBalance != null ? naira(scenario.minQualifyingBalance) : "—"}</TD>
      <TD>{scenario.isActive ? <span className="text-emerald-700">Active</span> : <span className="text-muted-foreground">Disabled</span>}</TD>
      <TD>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(true);
              onDraftChange(Number(percentage));
            }}
          >
            Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={toggleActive}>
            {scenario.isActive ? "Disable" : "Enable"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={remove}>
            Delete
          </Button>
        </div>
      </TD>
    </TR>
  );
}

function AddScenarioForm({ onDraftChange }: { onDraftChange: (pct: number | null) => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [percentage, setPercentage] = useState("");
  const [basis, setBasis] = useState<DividendCalculationBasis>("SHARE_CAPITAL_TOTAL");

  function setPercentageAndDraft(v: string) {
    setPercentage(v);
    const n = Number(v);
    onDraftChange(v !== "" && Number.isFinite(n) ? n : null);
  }

  function add() {
    setError(null);
    if (!key.trim() || !label.trim() || !percentage) return setError("Key, label and percentage are required.");
    startTransition(async () => {
      const r = await createScenarioAction({
        key,
        label,
        percentage: Number(percentage) / 100,
        calculationBasis: basis,
        inactiveMemberTreatment: "EXCLUDE",
        newJoinerTreatment: "PRORATE",
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setKey("");
      setLabel("");
      setPercentage("");
      onDraftChange(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2 border-t p-4">
      <p className="text-sm font-medium">Add a scenario</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div>
          <Label htmlFor="newKey">Key</Label>
          <Input id="newKey" value={key} onChange={(e) => setKey(e.target.value)} placeholder="SHARE_CAPITAL" />
        </div>
        <div>
          <Label htmlFor="newLabel">Label</Label>
          <Input id="newLabel" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Share capital" />
        </div>
        <div>
          <Label htmlFor="newPct">Percentage</Label>
          <Input id="newPct" type="number" value={percentage} onChange={(e) => setPercentageAndDraft(e.target.value)} placeholder="20" />
        </div>
        <div>
          <Label htmlFor="newBasis">Calculation basis</Label>
          <Select id="newBasis" value={basis} onChange={(e) => setBasis(e.target.value as DividendCalculationBasis)}>
            {BASIS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <Button size="sm" disabled={pending} onClick={add}>
        Add scenario
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function DividendScenarioManager({ scenarios }: { scenarios: ScenarioRow[] }) {
  const [drafts, setDrafts] = useState<Record<string, number | null>>({});
  const savedActiveSum = scenarios.filter((s) => s.isActive).reduce((a, s) => a + Number(s.percentage) * 100, 0);
  const draftAdjustment = scenarios
    .filter((s) => s.isActive && drafts[s.id] != null)
    .reduce((a, s) => a + ((drafts[s.id] as number) - Number(s.percentage) * 100), 0);
  const newDraft = drafts["__new__"];
  const liveSum = savedActiveSum + draftAdjustment + (newDraft ?? 0);
  const isLive = Object.values(drafts).some((v) => v != null);

  function setDraft(key: string, pct: number | null) {
    setDrafts((prev) => {
      const next = { ...prev };
      if (pct == null) delete next[key];
      else next[key] = pct;
      return next;
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dividend allocation scenarios</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <p className={`text-sm ${Math.abs(liveSum - 100) > 0.05 ? "text-destructive" : "text-emerald-700"}`}>
          {isLive ? "Total allocation (as you edit)" : "Active scenarios total"}: {liveSum.toFixed(2)}%{" "}
          {Math.abs(liveSum - 100) > 0.05 &&
            `— Dividend allocation percentages must total 100%. Current allocation is ${liveSum.toFixed(2)}%. Please allocate the remaining ${(100 - liveSum).toFixed(2)}% before proceeding.`}
        </p>
        <Table>
          <THead>
            <TR>
              <TH>Scenario</TH>
              <TH>%</TH>
              <TH>Calculation basis</TH>
              <TH>Min qualifying balance</TH>
              <TH>Status</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {scenarios.map((s) => (
              <ScenarioRowEditor key={s.id} scenario={s} onDraftChange={(pct) => setDraft(s.id, pct)} />
            ))}
            {scenarios.length === 0 && (
              <TR>
                <TD colSpan={6} className="py-8 text-center text-muted-foreground">
                  No scenarios configured.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
        <AddScenarioForm onDraftChange={(pct) => setDraft("__new__", pct)} />
      </CardContent>
    </Card>
  );
}
