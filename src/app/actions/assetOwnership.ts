"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/assetOwnership";
import * as docsSvc from "@/lib/services/assetAcquisitions";
import type { AssetDocumentType } from "@prisma/client";

export async function startOwnershipDocumentationAction(allocationId: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.startOwnershipDocumentation(ctx, allocationId);
      return { message: "Ownership documentation started." };
    },
    [`/asset-allocations/${allocationId}`],
  );
}

export async function transferOwnershipAction(allocationId: string, note?: string) {
  return act(
    "approvals.manage",
    async (ctx) => {
      await svc.transferOwnership(ctx, allocationId, note ?? null);
      return { message: "Ownership transferred." };
    },
    [`/asset-allocations/${allocationId}`],
  );
}

export async function closeOwnershipRecordAction(allocationId: string, note?: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await svc.closeOwnershipRecord(ctx, allocationId, note ?? null);
      return { message: "Ownership record closed." };
    },
    [`/asset-allocations/${allocationId}`],
  );
}

export async function uploadOwnershipDocumentAction(input: {
  allocationId: string;
  ownershipRecordId: string;
  documentType: AssetDocumentType;
  file: File;
}) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await docsSvc.uploadAssetDocument(ctx, {
        entityType: "OWNERSHIP_RECORD",
        entityId: input.ownershipRecordId,
        documentType: input.documentType,
        file: { fileName: input.file.name, mimeType: input.file.type, data: Buffer.from(await input.file.arrayBuffer()) },
      });
      return { message: "Document uploaded." };
    },
    [`/asset-allocations/${input.allocationId}`],
  );
}

export async function deleteOwnershipDocumentAction(id: string, allocationId: string) {
  return act(
    "assetAcquisition.manage",
    async (ctx) => {
      await docsSvc.deleteAssetDocument(ctx, id);
      return { message: "Document removed." };
    },
    [`/asset-allocations/${allocationId}`],
  );
}
