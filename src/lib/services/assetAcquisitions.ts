import { db, type Db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import { postJournalEntry, ensureAssetAcquisitionAccounts, PROPERTY_HELD_FOR_SALE_CODE, SUSPENSE_ACCOUNT_CODE } from "./ledger";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AssetCategory, AssetDocumentEntityType, AssetDocumentType, Prisma } from "@prisma/client";

function requirePerm(ctx: Ctx, perm: "assetAcquisition.view" | "assetAcquisition.manage" | "approvals.manage") {
  if (!can(ctx.role, perm)) throw new ForbiddenError(perm);
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

async function accountIdByCode(tx: Db | Prisma.TransactionClient, code: string, ctx: Ctx): Promise<string> {
  const account = await tx.account.findFirstOrThrow({ where: { code, ...orgScope(ctx) } });
  return account.id;
}

/** Same rule as fixedAssets.ts's validateFundingSource: a real, active, non-income/expense
 * account, with a note required when the source is unknown (suspense). */
async function validateFundingSource(tx: Db | Prisma.TransactionClient, accountId: string, note?: string | null) {
  const account = await tx.account.findUnique({ where: { id: accountId } });
  if (!account || !account.isActive) throw new Error("The selected funding source account could not be found or is inactive.");
  if (account.type === "INCOME" || account.type === "EXPENSE") {
    throw new Error("Choose a Bank, Liability, or Equity account as the funding source — not an income or expense account.");
  }
  if (account.code === SUSPENSE_ACCOUNT_CODE && !note?.trim()) {
    throw new Error("Explain why this asset's funding source is unknown (who will investigate and resolve it).");
  }
}

export interface AssetAcquisitionInput {
  title: string;
  category: AssetCategory;
  description?: string | null;
  location?: string | null;
  specification?: string | null;
  acquisitionCost: number;
  acquisitionExpenses?: number;
  sellingPrice: number;
  totalUnits?: number;
  sellerName?: string | null;
  sellerDetails?: string | null;
  acquisitionDate: Date;
  fundingSourceAccountId: string;
  fundingSourceNote?: string | null;
  surveyPlanRef?: string | null;
  certificateOfOccupancyRef?: string | null;
  deedOfAssignmentRef?: string | null;
  titleRegistrationRef?: string | null;
}

function validateAssetAcquisitionInput(input: AssetAcquisitionInput) {
  if (!input.title.trim()) throw new Error("A title is required.");
  if (!(input.acquisitionCost > 0)) throw new Error("Acquisition cost must be greater than zero.");
  if (input.acquisitionExpenses != null && input.acquisitionExpenses < 0) throw new Error("Acquisition expenses cannot be negative.");
  if (!(input.sellingPrice > 0)) throw new Error("Selling price must be greater than zero.");
  const totalUnits = input.totalUnits ?? 1;
  if (!Number.isInteger(totalUnits) || totalUnits < 1) throw new Error("Total units must be a whole number of at least 1.");
  if (!input.fundingSourceAccountId) throw new Error("Select where this acquisition's funding came from.");
}

function assetData(input: AssetAcquisitionInput) {
  return {
    title: input.title.trim(),
    category: input.category,
    description: input.description?.trim() || null,
    location: input.location?.trim() || null,
    specification: input.specification?.trim() || null,
    acquisitionCost: round2(input.acquisitionCost),
    acquisitionExpenses: round2(input.acquisitionExpenses ?? 0),
    sellingPrice: round2(input.sellingPrice),
    sellerName: input.sellerName?.trim() || null,
    sellerDetails: input.sellerDetails?.trim() || null,
    acquisitionDate: input.acquisitionDate,
    fundingSourceAccountId: input.fundingSourceAccountId,
    fundingSourceNote: input.fundingSourceNote?.trim() || null,
    surveyPlanRef: input.surveyPlanRef?.trim() || null,
    certificateOfOccupancyRef: input.certificateOfOccupancyRef?.trim() || null,
    deedOfAssignmentRef: input.deedOfAssignmentRef?.trim() || null,
    titleRegistrationRef: input.titleRegistrationRef?.trim() || null,
  };
}

/** Registers a new acquisition as DRAFT, with one AssetUnit row per unit (a single-buyer
 * acquisition still gets exactly one unit) — so "one asset" and "many plots" are the same
 * code path everywhere else in this module. */
export async function registerAsset(ctx: Ctx, input: AssetAcquisitionInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  validateAssetAcquisitionInput(input);
  const totalUnits = input.totalUnits ?? 1;

  return db.$transaction(async (tx) => {
    await validateFundingSource(tx, input.fundingSourceAccountId, input.fundingSourceNote);
    const asset = await tx.assetAcquisition.create({
      data: { ...assetData(input), totalUnits, createdById: ctx.userId, requestedById: ctx.userId, ...orgScope(ctx) },
    });
    await tx.assetUnit.createMany({
      data: Array.from({ length: totalUnits }, (_, i) => ({ assetId: asset.id, unitLabel: `Unit ${i + 1}`, ...orgScope(ctx) })),
    });
    await logAudit(ctx, { action: "ASSET_ACQUISITION_REGISTERED", entityType: "AssetAcquisition", entityId: asset.id, after: asset });
    return asset;
  });
}

export async function updateAsset(ctx: Ctx, id: string, input: AssetAcquisitionInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  validateAssetAcquisitionInput(input);
  const existing = await db.assetAcquisition.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status === "APPROVED") throw new Error("This acquisition has already been approved and posted — it can no longer be edited.");

  return db.$transaction(async (tx) => {
    await validateFundingSource(tx, input.fundingSourceAccountId, input.fundingSourceNote);
    const updated = await tx.assetAcquisition.update({
      where: { id, ...orgScope(ctx) },
      data: {
        ...assetData(input),
        // A rejected acquisition being corrected goes back to draft — it must be resubmitted.
        status: existing.status === "REJECTED" ? "DRAFT" : existing.status,
        rejectionReason: existing.status === "REJECTED" ? null : existing.rejectionReason,
      },
    });
    await logAudit(ctx, { action: "ASSET_ACQUISITION_UPDATED", entityType: "AssetAcquisition", entityId: id, before: existing, after: updated });
    return updated;
  });
}

export async function submitForApproval(ctx: Ctx, id: string) {
  requirePerm(ctx, "assetAcquisition.manage");
  const existing = await db.assetAcquisition.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "DRAFT") throw new Error("Only a draft acquisition can be submitted for approval.");
  const updated = await db.assetAcquisition.update({
    where: { id, ...orgScope(ctx) },
    data: { status: "PENDING_APPROVAL", requestedById: existing.requestedById ?? ctx.userId },
  });
  await logAudit(ctx, { action: "ASSET_ACQUISITION_SUBMITTED", entityType: "AssetAcquisition", entityId: id, before: existing, after: updated });
  return updated;
}

export async function listPendingAcquisitions(ctx: Ctx) {
  requirePerm(ctx, "approvals.manage");
  return db.assetAcquisition.findMany({ where: { status: "PENDING_APPROVAL", ...orgScope(ctx) }, orderBy: { createdAt: "asc" } });
}

/** Mirrors loans.ts's assertCanReview: approvals.manage plus separation of duties. Also requires
 * assetAcquisition.manage up front so a reviewer who can approve OTHER modules (e.g. a Branch
 * Officer, who holds approvals.manage but not this module's manage permission) gets a clear
 * rejection here rather than a confusing one from postJournalEntry's own ledger.manage check. */
async function assertCanReview(ctx: Ctx, requestedById: string | null) {
  requirePerm(ctx, "approvals.manage");
  requirePerm(ctx, "assetAcquisition.manage");
  if (requestedById === ctx.userId) {
    throw new Error("You can't approve or reject your own asset acquisition request — ask another Admin or Treasurer.");
  }
}

/** Approving posts a balanced journal entry (debit property held for sale, credit the funding
 * source, for cost + expenses) and makes the asset's units visible as available for Phase 2's
 * member applications. */
export async function approveAcquisition(ctx: Ctx, id: string) {
  const existing = await db.assetAcquisition.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "PENDING_APPROVAL") throw new Error("Only an acquisition pending approval can be approved.");
  await assertCanReview(ctx, existing.requestedById);
  if (!existing.fundingSourceAccountId) throw new Error("This acquisition has no funding source on file — edit it before approving.");

  return db.$transaction(async (tx) => {
    await ensureAssetAcquisitionAccounts(tx, ctx);
    await validateFundingSource(tx, existing.fundingSourceAccountId!, existing.fundingSourceNote);

    const propertyAccountId = await accountIdByCode(tx, PROPERTY_HELD_FOR_SALE_CODE, ctx);
    const totalCost = round2(num(existing.acquisitionCost) + num(existing.acquisitionExpenses));
    const entry = await postJournalEntry(
      ctx,
      {
        entryDate: new Date(),
        reference: existing.id,
        memo: `Asset acquired for resale to members: ${existing.title}`,
        lines: [
          { accountId: propertyAccountId, debit: totalCost, credit: 0 },
          { accountId: existing.fundingSourceAccountId!, debit: 0, credit: totalCost },
        ],
      },
      tx,
    );

    const updated = await tx.assetAcquisition.update({
      where: { id, ...orgScope(ctx) },
      data: {
        status: "APPROVED",
        approvedById: ctx.userId,
        approvedByName: ctx.name,
        approvedAt: new Date(),
        acquisitionJournalEntryId: entry.id,
      },
    });
    await logAudit(ctx, { action: "ASSET_ACQUISITION_APPROVED", entityType: "AssetAcquisition", entityId: id, before: existing, after: updated });
    return updated;
  });
}

export async function rejectAcquisition(ctx: Ctx, id: string, reason: string) {
  const existing = await db.assetAcquisition.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (existing.status !== "PENDING_APPROVAL") throw new Error("Only an acquisition pending approval can be rejected.");
  await assertCanReview(ctx, existing.requestedById);
  if (!reason.trim()) throw new Error("A rejection reason is required.");
  const updated = await db.assetAcquisition.update({
    where: { id, ...orgScope(ctx) },
    data: { status: "REJECTED", approvedById: ctx.userId, approvedByName: ctx.name, approvedAt: new Date(), rejectionReason: reason.trim() },
  });
  await logAudit(ctx, { action: "ASSET_ACQUISITION_REJECTED", entityType: "AssetAcquisition", entityId: id, before: existing, after: updated });
  return updated;
}

export async function listAssets(ctx: Ctx) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetAcquisition.findMany({ where: { ...orgScope(ctx) }, orderBy: { createdAt: "desc" }, include: { units: true, fundingSourceAccount: true } });
}

export async function getAsset(ctx: Ctx, id: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetAcquisition.findUniqueOrThrow({ where: { id, ...orgScope(ctx) }, include: { units: true, fundingSourceAccount: true } });
}

// -------------------------------------------------------------------------------------------
// Documents — polymorphic entityType/entityId storage, same size/mime rule as
// dividendPayments.ts's proof-of-payment file (5MB cap, JPEG/PNG/WEBP/PDF).
// -------------------------------------------------------------------------------------------

const MAX_DOCUMENT_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_DOCUMENT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export interface AssetDocumentFileInput {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

function validateDocumentFile(file: AssetDocumentFileInput) {
  if (file.data.byteLength === 0) throw new Error("The attached file is empty.");
  if (file.data.byteLength > MAX_DOCUMENT_FILE_SIZE) throw new Error("File must be 5MB or smaller.");
  if (!ALLOWED_DOCUMENT_MIME_TYPES.includes(file.mimeType)) {
    throw new Error("File must be a JPEG, PNG, WEBP image or a PDF.");
  }
}

/** Confirms the polymorphic entityId actually points at something, for every entityType — not
 * just ASSET — so a typo'd or stale id can't silently create an orphaned AssetDocument that no
 * listAssetDocuments call will ever surface. */
async function assertDocumentEntityExists(entityType: AssetDocumentEntityType, entityId: string) {
  const exists = await (() => {
    switch (entityType) {
      case "ASSET":
        return db.assetAcquisition.findUnique({ where: { id: entityId }, select: { id: true } });
      case "APPLICATION":
        return db.assetApplication.findUnique({ where: { id: entityId }, select: { id: true } });
      case "ALLOCATION":
        return db.assetAllocation.findUnique({ where: { id: entityId }, select: { id: true } });
      case "OWNERSHIP_RECORD":
        return db.assetOwnershipRecord.findUnique({ where: { id: entityId }, select: { id: true } });
    }
  })();
  if (!exists) throw new Error("The record this document is being attached to could not be found.");
}

export async function uploadAssetDocument(
  ctx: Ctx,
  input: { entityType: AssetDocumentEntityType; entityId: string; documentType: AssetDocumentType; file: AssetDocumentFileInput },
) {
  requirePerm(ctx, "assetAcquisition.manage");
  validateDocumentFile(input.file);
  await assertDocumentEntityExists(input.entityType, input.entityId);
  const doc = await db.assetDocument.create({
    data: {
      entityType: input.entityType,
      entityId: input.entityId,
      documentType: input.documentType,
      fileName: input.file.fileName,
      mimeType: input.file.mimeType,
      data: new Uint8Array(input.file.data),
      uploadedById: ctx.userId,
      ...orgScope(ctx),
    },
    omit: { data: true },
  });
  await logAudit(ctx, { action: "ASSET_DOCUMENT_UPLOADED", entityType: "AssetDocument", entityId: doc.id, after: doc });
  return doc;
}

export async function listAssetDocuments(ctx: Ctx, entityType: AssetDocumentEntityType, entityId: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetDocument.findMany({ where: { entityType, entityId, ...orgScope(ctx) }, orderBy: { createdAt: "desc" }, omit: { data: true } });
}

export async function getAssetDocument(ctx: Ctx, id: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetDocument.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
}

export async function deleteAssetDocument(ctx: Ctx, id: string) {
  requirePerm(ctx, "assetAcquisition.manage");
  const existing = await db.assetDocument.findUniqueOrThrow({ where: { id, ...orgScope(ctx) }, omit: { data: true } });
  await db.assetDocument.delete({ where: { id, ...orgScope(ctx) } });
  await logAudit(ctx, { action: "ASSET_DOCUMENT_DELETED", entityType: "AssetDocument", entityId: id, before: existing });
}
