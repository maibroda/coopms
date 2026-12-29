"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { proposeAssetCancellationAction } from "@/app/actions/assetCancellations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AssetCancellationProposeButton({ allocationId }: { allocationId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const r = await proposeAssetCancellationAction(allocationId, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Propose cancellation
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-1">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for cancelling" className="h-8 w-56 text-xs" />
        <Button size="sm" variant="destructive" disabled={pending || !reason.trim()} onClick={submit}>
          Submit proposal
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Back
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Nothing is cancelled yet — another Admin or Treasurer must review and approve this.</p>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
