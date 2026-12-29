"use client";
import { useState, useTransition } from "react";
import { updateAssetPurchaseSettingsAction } from "@/app/actions/settings";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import type { AssetPurchaseSettingsValue } from "@/lib/services/settings";

export function AssetPurchaseSettingsForm({ settings }: { settings: AssetPurchaseSettingsValue }) {
  const [minMembershipMonths, setMinMembershipMonths] = useState(String(settings.minMembershipMonths));
  const [minSavingsBalance, setMinSavingsBalance] = useState(String(settings.minSavingsBalance));
  const [blockIfLoanDefaulted, setBlockIfLoanDefaulted] = useState(settings.blockIfLoanDefaulted);
  const [minDepositPercent, setMinDepositPercent] = useState(String(settings.minDepositPercent));
  const [maxInstalmentMonths, setMaxInstalmentMonths] = useState(String(settings.maxInstalmentMonths));
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const r = await updateAssetPurchaseSettingsAction({
        minMembershipMonths,
        minSavingsBalance,
        blockIfLoanDefaulted: String(blockIfLoanDefaulted),
        minDepositPercent,
        maxInstalmentMonths,
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setSuccess(r.message ?? "Saved.");
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="minMembershipMonths">Minimum membership tenure (months)</Label>
          <Input id="minMembershipMonths" type="number" min="0" step="1" value={minMembershipMonths} onChange={(e) => setMinMembershipMonths(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="minSavingsBalance">Minimum savings balance (₦)</Label>
          <Input id="minSavingsBalance" type="number" min="0" step="0.01" value={minSavingsBalance} onChange={(e) => setMinSavingsBalance(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="minDepositPercent">Minimum deposit (% of selling price)</Label>
          <Input id="minDepositPercent" type="number" min="0" max="100" step="0.01" value={minDepositPercent} onChange={(e) => setMinDepositPercent(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="maxInstalmentMonths">Maximum instalment duration (months)</Label>
          <Input id="maxInstalmentMonths" type="number" min="1" step="1" value={maxInstalmentMonths} onChange={(e) => setMaxInstalmentMonths(e.target.value)} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={blockIfLoanDefaulted} onChange={(e) => setBlockIfLoanDefaulted(e.target.checked)} />
        Block applications from members with a loan currently in default
      </label>

      <Button type="submit" disabled={pending}>
        Save policy
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {success && <p className="text-sm text-emerald-700">{success}</p>}
    </form>
  );
}
