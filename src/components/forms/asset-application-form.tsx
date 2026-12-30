"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createAssetApplicationAction, requestAssetApplicationAction } from "@/app/actions/assetApplications";
import { naira } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AssetPurchaseEligibility } from "@/lib/services/assetApplications";

export function AssetApplicationForm({
  mode,
  members,
  assets,
  defaultMemberId,
  initialEligibility,
}: {
  mode: "staff" | "member";
  members?: { id: string; label: string }[];
  assets: { id: string; label: string }[];
  defaultMemberId?: string;
  initialEligibility: AssetPurchaseEligibility | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const v = Object.fromEntries(fd.entries());
    startTransition(async () => {
      const result = mode === "staff" ? await createAssetApplicationAction(v) : await requestAssetApplicationAction(v);
      if (!result.ok) return setError(result.error ?? "Something went wrong.");
      router.push(mode === "staff" ? "/asset-applications" : "/me/asset-purchase");
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {mode === "member" && (
        <p className="text-sm text-muted-foreground">Your application goes to the Treasurer/Admin for review.</p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Application details</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
          {mode === "staff" && (
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="memberId">Member</Label>
              <Select id="memberId" name="memberId" required defaultValue={defaultMemberId}>
                <option value="">Select a member…</option>
                {members?.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="assetId">Asset</Label>
            <Select id="assetId" name="assetId" required>
              <option value="">Select an asset…</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="unitsRequested">Units requested</Label>
            <Input id="unitsRequested" name="unitsRequested" type="number" min="1" step="1" defaultValue={1} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="proposedDepositAmount">Proposed deposit (₦, optional)</Label>
            <Input id="proposedDepositAmount" name="proposedDepositAmount" type="number" min="0" step="0.01" />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="applicantNote">Note (optional)</Label>
            <Textarea id="applicantNote" name="applicantNote" rows={3} />
          </div>
        </CardContent>
      </Card>

      {initialEligibility && (
        <Card>
          <CardHeader>
            <CardTitle>Eligibility</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-3">
            <Stat label="Savings balance" value={naira(initialEligibility.totalSavings)} ok={initialEligibility.meetsSavingsMinimum} />
            <Stat label="Membership tenure" value={`${initialEligibility.monthsAsMember} month(s)`} ok={initialEligibility.meetsMembershipTenure} />
            <Stat label="Loan default check" value={initialEligibility.hasDefaultedLoan ? "Has a defaulted loan" : "Clear"} ok={!initialEligibility.hasDefaultedLoan} />
          </CardContent>
          {!initialEligibility.eligible && (
            <CardContent className="px-4 pb-4 pt-0 text-sm text-destructive">
              This member does not currently meet the eligibility requirements for an asset purchase application.
            </CardContent>
          )}
        </Card>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Submitting…" : "Submit application"}
      </Button>
    </form>
  );
}

function Stat({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={ok ? "font-medium" : "font-medium text-destructive"}>{value}</p>
    </div>
  );
}
