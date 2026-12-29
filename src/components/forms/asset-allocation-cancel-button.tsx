"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelAssetAllocationAction } from "@/app/actions/assetAllocations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AssetAllocationCancelButton({ allocationId }: { allocationId: string }) {
  const router = useRouter();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const r = await cancelAssetAllocationAction(allocationId, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (!cancelling) {
    return (
      <Button size="sm" variant="outline" onClick={() => setCancelling(true)}>
        Cancel allocation
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-1">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Cancellation reason" className="h-8 w-56 text-xs" />
        <Button size="sm" variant="destructive" disabled={pending || !reason.trim()} onClick={submit}>
          Confirm cancel
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setCancelling(false)}>
          Back
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
