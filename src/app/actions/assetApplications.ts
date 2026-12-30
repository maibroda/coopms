"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/assetApplications";

type V = Record<string, unknown>;

function applicationFields(v: V) {
  return {
    assetId: String(v.assetId),
    unitsRequested: v.unitsRequested ? Number(v.unitsRequested) : 1,
    proposedDepositAmount: v.proposedDepositAmount ? Number(v.proposedDepositAmount) : null,
    applicantNote: v.applicantNote ? String(v.applicantNote) : null,
  };
}

export async function createAssetApplicationAction(v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.createAssetApplication(ctx, { ...applicationFields(v), memberId: String(v.memberId) });
      return { message: "Application created." };
    },
    ["/asset-applications", "/approvals"],
  );
}

export async function requestAssetApplicationAction(v: V) {
  return act(
    "self.request",
    async (ctx) => {
      await svc.requestAssetApplication(ctx, applicationFields(v));
      return { message: "Application submitted — you'll be notified once it's reviewed." };
    },
    ["/me/asset-purchase", "/approvals"],
  );
}

export async function approveAssetApplicationAction(id: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.approveApplication(ctx, id);
      return { message: "Application approved." };
    },
    ["/approvals", "/asset-applications", `/asset-applications/${id}`],
  );
}

export async function rejectAssetApplicationAction(id: string, reason: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.rejectApplication(ctx, id, reason);
      return { message: "Application rejected." };
    },
    ["/approvals", "/asset-applications", `/asset-applications/${id}`],
  );
}

export async function waitlistAssetApplicationAction(id: string, note: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.waitlistApplication(ctx, id, note);
      return { message: "Application waitlisted." };
    },
    ["/approvals", "/asset-applications", `/asset-applications/${id}`],
  );
}

export async function markAssetApplicationUnderReviewAction(id: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.markUnderReview(ctx, id);
      return { message: "Marked under review." };
    },
    [`/asset-applications/${id}`, "/asset-applications"],
  );
}

export async function cancelAssetApplicationAction(id: string) {
  return act(
    undefined,
    async (ctx) => {
      await svc.cancelApplication(ctx, id);
      return { message: "Application cancelled." };
    },
    [`/asset-applications/${id}`, "/asset-applications", "/me/asset-purchase"],
  );
}
