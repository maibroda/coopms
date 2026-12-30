"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/assetCancellations";

export async function proposeAssetCancellationAction(allocationId: string, reason: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.proposeAssetCancellation(ctx, allocationId, reason);
      return { message: "Cancellation proposed — awaiting approval." };
    },
    [`/asset-allocations/${allocationId}`, "/asset-allocations", "/approvals"],
  );
}

export async function approveAssetCancellationAction(
  id: string,
  allocationId: string,
  input: { refundAmount: number; forfeitAmount: number; refundAccountId?: string },
) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.approveAssetCancellation(ctx, id, input);
      return { message: "Cancellation approved — reversing entries posted." };
    },
    [`/asset-allocations/${allocationId}`, "/asset-allocations", "/approvals"],
  );
}

export async function rejectAssetCancellationAction(id: string, allocationId: string, reason: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.rejectAssetCancellation(ctx, id, reason);
      return { message: "Cancellation proposal rejected." };
    },
    [`/asset-allocations/${allocationId}`, "/asset-allocations", "/approvals"],
  );
}
