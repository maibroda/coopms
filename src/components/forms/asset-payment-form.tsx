"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordAssetPaymentAction } from "@/app/actions/assetPayments";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";

const CHANNELS = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "OTHER", label: "Other" },
];

export interface AccountOption {
  id: string;
  code: string;
  name: string;
}

export function AssetPaymentForm({ allocationId, accounts, outstandingBalance }: { allocationId: string; accounts: AccountOption[]; outstandingBalance: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(outstandingBalance));
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [channel, setChannel] = useState("BANK_TRANSFER");
  const [reference, setReference] = useState("");
  const [destinationAccountId, setDestinationAccountId] = useState(accounts[0]?.id ?? "");
  const [settleInFull, setSettleInFull] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} size="sm">
        Record payment
      </Button>
    );
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await recordAssetPaymentAction(allocationId, {
        amount,
        paidOn,
        channel,
        reference: reference || undefined,
        destinationAccountId,
        settleInFull: String(settleInFull),
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2 rounded-md border p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Amount (₦)</Label>
          <Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <Label>Date paid</Label>
          <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <Label>Channel</Label>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)}>
            {CHANNELS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Destination account</Label>
          <Select value={destinationAccountId} onChange={(e) => setDestinationAccountId(e.target.value)} required>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Reference (optional)</Label>
          <Input value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={settleInFull} onChange={(e) => setSettleInFull(e.target.checked)} />
        Settle in full now (applies the early-repayment discount, if any, to any interest not yet collected)
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          Record payment
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
