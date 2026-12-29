"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { restructureAssetAllocationAction } from "@/app/actions/assetPayments";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const FREQUENCIES = [
  { value: "WEEKLY", label: "Weekly" },
  { value: "BIWEEKLY", label: "Biweekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "CUSTOM", label: "Custom interval" },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function AssetRestructureForm({
  allocationId,
  defaultInterestRate,
  outstandingBalance,
}: {
  allocationId: string;
  defaultInterestRate: number;
  outstandingBalance: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [interestRate, setInterestRate] = useState(String(defaultInterestRate));
  const [frequency, setFrequency] = useState("MONTHLY");
  const [customIntervalDays, setCustomIntervalDays] = useState("30");
  const [numberOfInstalments, setNumberOfInstalments] = useState("12");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [repaymentType, setRepaymentType] = useState("FLAT");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Restructure
      </Button>
    );
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await restructureAssetAllocationAction(allocationId, {
        interestRate,
        frequency,
        customIntervalDays: frequency === "CUSTOM" ? customIntervalDays : undefined,
        numberOfInstalments,
        startDate,
        repaymentType,
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Restructure remaining plan</CardTitle>
        <p className="text-xs text-muted-foreground">
          Replaces the ₦{outstandingBalance.toLocaleString()} still owed with a fresh amortization under new terms. Already-paid instalments are
          kept as history.
        </p>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="New interest rate (%)">
              <Input type="number" min="0" step="0.01" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} required />
            </Field>
            <Field label="Repayment type">
              <Select value={repaymentType} onChange={(e) => setRepaymentType(e.target.value)}>
                <option value="FLAT">Flat</option>
                <option value="REDUCING">Reducing balance</option>
              </Select>
            </Field>
            <Field label="Frequency">
              <Select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                {FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </Field>
            {frequency === "CUSTOM" && (
              <Field label="Interval (days)">
                <Input type="number" min="1" step="1" value={customIntervalDays} onChange={(e) => setCustomIntervalDays(e.target.value)} required />
              </Field>
            )}
            <Field label="Number of instalments">
              <Input type="number" min="1" step="1" value={numberOfInstalments} onChange={(e) => setNumberOfInstalments(e.target.value)} required />
            </Field>
            <Field label="New start date">
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </Field>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={pending}>
              Confirm restructure
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
