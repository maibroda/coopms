"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/assetAcquisitions";
import type { AssetCategory, AssetDocumentEntityType, AssetDocumentType } from "@prisma/client";

type V = Record<string, unknown>;

const REVALIDATE_PATHS = ["/asset-acquisitions", "/approvals", "/reports/ledger"];

function assetFields(v: V): svc.AssetAcquisitionInput {
  return {
    title: String(v.title),
    category: v.category as AssetCategory,
    description: v.description ? String(v.description) : null,
    location: v.location ? String(v.location) : null,
    specification: v.specification ? String(v.specification) : null,
    acquisitionCost: Number(v.acquisitionCost),
    acquisitionExpenses: v.acquisitionExpenses ? Number(v.acquisitionExpenses) : 0,
    sellingPrice: Number(v.sellingPrice),
    totalUnits: v.totalUnits ? Number(v.totalUnits) : 1,
    sellerName: v.sellerName ? String(v.sellerName) : null,
    sellerDetails: v.sellerDetails ? String(v.sellerDetails) : null,
    acquisitionDate: new Date(String(v.acquisitionDate)),
    fundingSourceAccountId: String(v.fundingSourceAccountId),
    fundingSourceNote: v.fundingSourceNote ? String(v.fundingSourceNote) : null,
    surveyPlanRef: v.surveyPlanRef ? String(v.surveyPlanRef) : null,
    certificateOfOccupancyRef: v.certificateOfOccupancyRef ? String(v.certificateOfOccupancyRef) : null,
    deedOfAssignmentRef: v.deedOfAssignmentRef ? String(v.deedOfAssignmentRef) : null,
    titleRegistrationRef: v.titleRegistrationRef ? String(v.titleRegistrationRef) : null,
  };
}

export async function registerAssetAction(v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      const asset = await svc.registerAsset(ctx, assetFields(v));
      return { message: "Asset acquisition registered as a draft.", data: asset };
    },
    REVALIDATE_PATHS,
  );
}

export async function updateAssetAction(id: string, v: V) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.updateAsset(ctx, id, assetFields(v));
      return { message: "Asset acquisition updated." };
    },
    [...REVALIDATE_PATHS, `/asset-acquisitions/${id}`],
  );
}

export async function submitAssetForApprovalAction(id: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.submitForApproval(ctx, id);
      return { message: "Submitted for approval." };
    },
    [...REVALIDATE_PATHS, `/asset-acquisitions/${id}`],
  );
}

export async function approveAssetAcquisitionAction(id: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.approveAcquisition(ctx, id);
      return { message: "Asset acquisition approved and posted to the ledger." };
    },
    [...REVALIDATE_PATHS, `/asset-acquisitions/${id}`],
  );
}

export async function rejectAssetAcquisitionAction(id: string, reason: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.rejectAcquisition(ctx, id, reason);
      return { message: "Asset acquisition rejected." };
    },
    [...REVALIDATE_PATHS, `/asset-acquisitions/${id}`],
  );
}

export async function uploadAssetDocumentAction(input: {
  entityType: AssetDocumentEntityType;
  entityId: string;
  documentType: AssetDocumentType;
  file: File;
}) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.uploadAssetDocument(ctx, {
        entityType: input.entityType,
        entityId: input.entityId,
        documentType: input.documentType,
        file: { fileName: input.file.name, mimeType: input.file.type, data: Buffer.from(await input.file.arrayBuffer()) },
      });
      return { message: "Document uploaded." };
    },
    [`/asset-acquisitions/${input.entityId}`],
  );
}

export async function deleteAssetDocumentAction(id: string, entityId: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.deleteAssetDocument(ctx, id);
      return { message: "Document removed." };
    },
    [`/asset-acquisitions/${entityId}`],
  );
}
