"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  submitAssetForApprovalAction,
  approveAssetAcquisitionAction,
  rejectAssetAcquisitionAction,
} from "@/app/actions/assetAcquisitions";
import { Button } from "@/components/ui/button";
import { ApproveRejectButtons } from "@/components/forms/approve-reject-buttons";

export function AssetAcquisitionActions({
  assetId,
  status,
  canManage,
  canApprove,
}: {
  assetId: string;
  status: string;
  canManage: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const r = await submitAssetForApprovalAction(assetId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (status === "DRAFT" && canManage) {
    return (
      <div className="space-y-1">
        <Button size="sm" disabled={pending} onClick={submit}>
          Submit for approval
        </Button>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  if (status === "PENDING_APPROVAL" && canApprove) {
    return (
      <ApproveRejectButtons
        onApprove={() => approveAssetAcquisitionAction(assetId)}
        onReject={(reason) => rejectAssetAcquisitionAction(assetId, reason)}
      />
    );
  }

  return null;
}
