"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/assetPayments";
import type { InstalmentFrequency, RepaymentType } from "@/lib/calc";
import type { AssetPaymentChannel } from "@prisma/client";

type V = Record<string, unknown>;

export async function generateInstalmentScheduleAction(allocationId: string, v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.generateInstalmentSchedule(ctx, allocationId, {
        depositAmount: v.depositAmount ? Number(v.depositAmount) : undefined,
        interestRate: v.interestRate !== undefined && v.interestRate !== "" ? Number(v.interestRate) : undefined,
        frequency: String(v.frequency) as InstalmentFrequency,
        customIntervalDays: v.customIntervalDays ? Number(v.customIntervalDays) : undefined,
        numberOfInstalments: Number(v.numberOfInstalments),
        startDate: new Date(String(v.startDate)),
        repaymentType: v.repaymentType ? (String(v.repaymentType) as RepaymentType) : undefined,
      });
      return { message: "Payment plan generated." };
    },
    [`/asset-allocations/${allocationId}`, "/asset-allocations"],
  );
}

export async function restructureAssetAllocationAction(allocationId: string, v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.restructureAssetAllocation(ctx, allocationId, {
        interestRate: Number(v.interestRate),
        frequency: String(v.frequency) as InstalmentFrequency,
        customIntervalDays: v.customIntervalDays ? Number(v.customIntervalDays) : undefined,
        numberOfInstalments: Number(v.numberOfInstalments),
        startDate: new Date(String(v.startDate)),
        repaymentType: v.repaymentType ? (String(v.repaymentType) as RepaymentType) : undefined,
      });
      return { message: "Allocation restructured." };
    },
    [`/asset-allocations/${allocationId}`, "/asset-allocations"],
  );
}

export async function recordAssetPaymentAction(allocationId: string, v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.recordAssetPayment(ctx, allocationId, {
        amount: Number(v.amount),
        paidOn: String(v.paidOn),
        channel: String(v.channel) as AssetPaymentChannel,
        reference: v.reference ? String(v.reference) : null,
        destinationAccountId: String(v.destinationAccountId),
        settleInFull: v.settleInFull === "true" || v.settleInFull === "on",
      });
      return { message: "Payment recorded." };
    },
    [`/asset-allocations/${allocationId}`, "/asset-allocations"],
  );
}
