"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/fixedAssets";
import type { DepreciationMethod } from "@prisma/client";

const REVALIDATE_PATHS = ["/reports/fixed-assets", "/reports/profit-and-loss", "/reports/financial-position", "/reports/trial-balance", "/reports/ledger"];

export async function createFixedAssetAction(input: {
  label: string;
  category?: string;
  acquisitionDate: string;
  cost: number;
  salvageValue: number;
  depreciationMethod: DepreciationMethod;
  usefulLifeYears?: number | null;
  depreciationRatePercent?: number | null;
  fundingSourceAccountId: string;
  fundingSourceNote?: string;
}) {
  return act(
    "fixedAsset.manage",
    async (ctx) => {
      await svc.createFixedAsset(ctx, { ...input, acquisitionDate: new Date(input.acquisitionDate) });
      return { message: "Asset added." };
    },
    REVALIDATE_PATHS,
  );
}

export async function deleteFixedAssetAction(id: string) {
  return act(
    "fixedAsset.manage",
    async (ctx) => {
      await svc.deleteFixedAsset(ctx, id);
      return { message: "Asset removed." };
    },
    REVALIDATE_PATHS,
  );
}

export async function disposeFixedAssetAction(id: string, input: { disposalDate: string; proceeds: number; proceedsAccountId: string }) {
  return act(
    "fixedAsset.manage",
    async (ctx) => {
      await svc.disposeFixedAsset(ctx, id, { ...input, disposalDate: new Date(input.disposalDate) });
      return { message: "Asset disposed." };
    },
    REVALIDATE_PATHS,
  );
}
