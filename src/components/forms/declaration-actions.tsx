"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveDeclarationAction, deleteDraftDeclarationAction } from "@/app/actions/dividends";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

function defaultDeadline() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 30);
  return d.toISOString().slice(0, 10);
}

export function DeclarationActions({
  id,
  status,
  distributionMethod,
}: {
  id: string;
  status: string;
  distributionMethod: "CLAIM_BASED" | "AUTOMATIC_BANK";
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmingApprove, setConfirmingApprove] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimDeadline, setClaimDeadline] = useState(defaultDeadline());
  const [stage1, setStage1] = useState("7");
  const [stage2, setStage2] = useState("3");
  const [stage3, setStage3] = useState("1");
  const isAutomatic = distributionMethod === "AUTOMATIC_BANK";

  if (status === "APPROVED") return <span className="text-xs text-muted-foreground">Locked</span>;

  function approve() {
    setError(null);
    if (!isAutomatic && !claimDeadline) return setError("Claim deadline is required.");
    startTransition(async () => {
      const r = await approveDeclarationAction(
        id,
        isAutomatic ? undefined : claimDeadline,
        isAutomatic ? undefined : stage1 ? Number(stage1) : undefined,
        isAutomatic ? undefined : stage2 ? Number(stage2) : undefined,
        isAutomatic ? undefined : stage3 ? Number(stage3) : undefined,
      );
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setConfirmingApprove(false);
      router.refresh();
    });
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const r = await deleteDraftDeclarationAction(id);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.push("/dividends");
      router.refresh();
    });
  }

  if (confirmingApprove) {
    return (
      <Card className="border-amber-400/50">
        <CardContent className="space-y-3 p-3">
          <p className="text-sm">
            {isAutomatic
              ? "Approve and lock this declaration? A payment schedule will be generated for every eligible member — no claim action is required. It can no longer be recomputed or deleted afterward."
              : "Approve and lock this declaration? Members will be notified and can claim their dividend until the deadline below. It can no longer be recomputed or deleted afterward."}
          </p>
          {!isAutomatic && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <Label htmlFor="claimDeadline">Claim deadline</Label>
                <Input id="claimDeadline" type="date" value={claimDeadline} onChange={(e) => setClaimDeadline(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="stage1">1st reminder (days before)</Label>
                <Input id="stage1" type="number" min={0} value={stage1} onChange={(e) => setStage1(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="stage2">2nd reminder (days before)</Label>
                <Input id="stage2" type="number" min={0} value={stage2} onChange={(e) => setStage2(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="stage3">Final reminder (days before)</Label>
                <Input id="stage3" type="number" min={0} value={stage3} onChange={(e) => setStage3(e.target.value)} />
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={pending} onClick={approve}>
              {pending ? "Approving…" : "Yes, approve"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmingApprove(false)}>
              Cancel
            </Button>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </CardContent>
      </Card>
    );
  }

  if (confirmingDelete) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="flex flex-wrap items-center gap-2 p-3">
          <p className="text-sm">Delete this draft declaration? This cannot be undone.</p>
          <Button size="sm" variant="destructive" disabled={pending} onClick={remove}>
            {pending ? "Deleting…" : "Yes, delete"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirmingDelete(false)}>
            Cancel
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" disabled={pending} onClick={() => setConfirmingApprove(true)}>
        Approve
      </Button>
      <Button size="sm" variant="destructive" disabled={pending} onClick={() => setConfirmingDelete(true)}>
        Delete
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
