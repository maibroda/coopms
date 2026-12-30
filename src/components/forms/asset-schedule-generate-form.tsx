"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { generateInstalmentScheduleAction } from "@/app/actions/assetPayments";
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

export function AssetScheduleGenerateForm({ allocationId, defaultDepositAmount, defaultInterestRate }: { allocationId: string; defaultDepositAmount: number; defaultInterestRate: number }) {
  const router = useRouter();
  const [depositAmount, setDepositAmount] = useState(String(defaultDepositAmount));
  const [interestRate, setInterestRate] = useState(String(defaultInterestRate));
  const [frequency, setFrequency] = useState("MONTHLY");
  const [customIntervalDays, setCustomIntervalDays] = useState("30");
  const [numberOfInstalments, setNumberOfInstalments] = useState("12");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [repaymentType, setRepaymentType] = useState("FLAT");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await generateInstalmentScheduleAction(allocationId, {
        depositAmount,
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
        <CardTitle>Generate payment plan</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Deposit (₦)">
              <Input type="number" min="0" step="0.01" value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} required />
            </Field>
            <Field label="Interest rate (%)">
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
            <Field label="Start date">
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </Field>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={pending}>
            Generate plan
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
