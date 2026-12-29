"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/assetAllocations";

type V = Record<string, unknown>;

export async function allocateAssetAction(v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      const unitIds = String(v.unitIds || "").split(",").filter(Boolean);
      const owners = v.ownersJson ? (JSON.parse(String(v.ownersJson)) as { memberId: string; sharePercent: number }[]) : undefined;
      await svc.allocateAsset(ctx, {
        applicationId: String(v.applicationId),
        unitIds,
        owners,
        notes: v.notes ? String(v.notes) : null,
      });
      return { message: "Asset allocated." };
    },
    ["/asset-applications", `/asset-applications/${v.applicationId}`, "/asset-allocations"],
  );
}

export async function cancelAssetAllocationAction(id: string, reason: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.cancelAllocation(ctx, id, reason);
      return { message: "Allocation cancelled and the unit is available again." };
    },
    ["/asset-allocations", `/asset-allocations/${id}`, "/asset-applications"],
  );
}
