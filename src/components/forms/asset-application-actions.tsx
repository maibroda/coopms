"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  approveAssetApplicationAction,
  rejectAssetApplicationAction,
  waitlistAssetApplicationAction,
  cancelAssetApplicationAction,
} from "@/app/actions/assetApplications";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AssetApplicationActions({
  applicationId,
  status,
  isOwnRequest,
  canReview,
  canCancel,
}: {
  applicationId: string;
  status: string;
  isOwnRequest: boolean;
  canReview: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"idle" | "reject" | "waitlist">("idle");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const r = await action();
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setMode("idle");
      setNote("");
      router.refresh();
    });
  }

  const reviewable = ["SUBMITTED", "UNDER_REVIEW"].includes(status);
  const cancellable = ["SUBMITTED", "UNDER_REVIEW", "APPROVED", "WAITLISTED"].includes(status);

  return (
    <div className="space-y-2">
      {canReview && reviewable && mode === "idle" && (
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" disabled={pending} onClick={() => run(() => approveAssetApplicationAction(applicationId))}>
            Approve
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setMode("waitlist")}>
            Waitlist
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setMode("reject")}>
            Reject
          </Button>
        </div>
      )}

      {canReview && (mode === "reject" || mode === "waitlist") && (
        <div className="flex items-center gap-1">
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={mode === "reject" ? "Rejection reason" : "Waitlist note (optional)"}
            className="h-8 w-56 text-xs"
          />
          <Button
            size="sm"
            variant={mode === "reject" ? "destructive" : "default"}
            disabled={pending || (mode === "reject" && !note.trim())}
            onClick={() =>
              run(() =>
                mode === "reject" ? rejectAssetApplicationAction(applicationId, note) : waitlistAssetApplicationAction(applicationId, note),
              )
            }
          >
            Confirm {mode === "reject" ? "reject" : "waitlist"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("idle")}>
            Cancel
          </Button>
        </div>
      )}

      {(canCancel || isOwnRequest) && cancellable && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => cancelAssetApplicationAction(applicationId))}>
          Withdraw application
        </Button>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
