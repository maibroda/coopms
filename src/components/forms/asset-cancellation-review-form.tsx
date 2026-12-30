"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveAssetCancellationAction, rejectAssetCancellationAction } from "@/app/actions/assetCancellations";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import type { AccountOption } from "./asset-payment-form";

export function AssetCancellationReviewForm({
  cancellationId,
  allocationId,
  netCollected,
  proposedRefundAmount,
  proposedForfeitAmount,
  refundAccounts,
}: {
  cancellationId: string;
  allocationId: string;
  netCollected: number;
  proposedRefundAmount: number;
  proposedForfeitAmount: number;
  refundAccounts: AccountOption[];
}) {
  const router = useRouter();
  const [refundAmount, setRefundAmount] = useState(String(proposedRefundAmount));
  const [forfeitAmount, setForfeitAmount] = useState(String(proposedForfeitAmount));
  const [refundAccountId, setRefundAccountId] = useState(refundAccounts[0]?.id ?? "");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const split = Number(refundAmount || 0) + Number(forfeitAmount || 0);
  const splitOk = Math.abs(split - netCollected) < 0.01;

  function approve() {
    setError(null);
    startTransition(async () => {
      const r = await approveAssetCancellationAction(cancellationId, allocationId, {
        refundAmount: Number(refundAmount),
        forfeitAmount: Number(forfeitAmount),
        refundAccountId: Number(refundAmount) > 0 ? refundAccountId : undefined,
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function reject() {
    setError(null);
    startTransition(async () => {
      const r = await rejectAssetCancellationAction(cancellationId, allocationId, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (rejecting) {
    return (
      <div className="flex flex-col items-start gap-1">
        <div className="flex items-center gap-1">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" className="h-8 w-40 text-xs" />
          <Button size="sm" variant="destructive" disabled={pending || !reason.trim()} onClick={reject}>
            Confirm reject
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
            Back
          </Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Refund (₦)</Label>
          <Input type="number" min="0" step="0.01" className="h-8 text-xs" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Forfeit (₦)</Label>
          <Input type="number" min="0" step="0.01" className="h-8 text-xs" value={forfeitAmount} onChange={(e) => setForfeitAmount(e.target.value)} />
        </div>
      </div>
      {Number(refundAmount) > 0 && (
        <div className="space-y-1">
          <Label className="text-xs">Refund from</Label>
          <Select className="h-8 text-xs" value={refundAccountId} onChange={(e) => setRefundAccountId(e.target.value)}>
            {refundAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {!splitOk && <p className="text-xs text-destructive">Refund + forfeit must total ₦{netCollected.toLocaleString()}.</p>}
      <div className="flex items-center gap-1">
        <Button size="sm" disabled={pending || !splitOk} onClick={approve}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
          Reject
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
