-- CreateEnum
CREATE TYPE "AssetCategory" AS ENUM ('LANDED_PROPERTY', 'RESIDENTIAL_BUILDING', 'COMMERCIAL_PROPERTY', 'APARTMENT', 'VEHICLE', 'OTHER');

-- CreateEnum
CREATE TYPE "AssetAcquisitionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AssetUnitStatus" AS ENUM ('AVAILABLE', 'ALLOCATED', 'SOLD', 'DISPOSED');

-- CreateEnum
CREATE TYPE "AssetDocumentEntityType" AS ENUM ('ASSET', 'APPLICATION', 'ALLOCATION', 'OWNERSHIP_RECORD');

-- CreateEnum
CREATE TYPE "AssetDocumentType" AS ENUM ('SURVEY_PLAN', 'CERTIFICATE_OF_OCCUPANCY', 'DEED_OF_ASSIGNMENT', 'TITLE_REGISTRATION', 'ALLOCATION_LETTER', 'PURCHASE_AGREEMENT', 'RECEIPT', 'OWNERSHIP_TRANSFER', 'IMAGE', 'OTHER');

-- CreateTable
CREATE TABLE "AssetAcquisition" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "AssetCategory" NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "specification" TEXT,
    "acquisitionCost" DECIMAL(14,2) NOT NULL,
    "acquisitionExpenses" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sellingPrice" DECIMAL(14,2) NOT NULL,
    "totalUnits" INTEGER NOT NULL DEFAULT 1,
    "sellerName" TEXT,
    "sellerDetails" TEXT,
    "acquisitionDate" TIMESTAMP(3) NOT NULL,
    "status" "AssetAcquisitionStatus" NOT NULL DEFAULT 'DRAFT',
    "fundingSourceAccountId" TEXT,
    "fundingSourceNote" TEXT,
    "acquisitionJournalEntryId" TEXT,
    "surveyPlanRef" TEXT,
    "certificateOfOccupancyRef" TEXT,
    "deedOfAssignmentRef" TEXT,
    "titleRegistrationRef" TEXT,
    "requestedById" TEXT,
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetAcquisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetUnit" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "sellingPriceOverride" DECIMAL(14,2),
    "status" "AssetUnitStatus" NOT NULL DEFAULT 'AVAILABLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetDocument" (
    "id" TEXT NOT NULL,
    "entityType" "AssetDocumentEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "documentType" "AssetDocumentType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssetAcquisition_status_idx" ON "AssetAcquisition"("status");

-- CreateIndex
CREATE INDEX "AssetAcquisition_category_idx" ON "AssetAcquisition"("category");

-- CreateIndex
CREATE INDEX "AssetUnit_assetId_idx" ON "AssetUnit"("assetId");

-- CreateIndex
CREATE INDEX "AssetUnit_status_idx" ON "AssetUnit"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AssetUnit_assetId_unitLabel_key" ON "AssetUnit"("assetId", "unitLabel");

-- CreateIndex
CREATE INDEX "AssetDocument_entityType_entityId_idx" ON "AssetDocument"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "AssetAcquisition" ADD CONSTRAINT "AssetAcquisition_fundingSourceAccountId_fkey" FOREIGN KEY ("fundingSourceAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAcquisition" ADD CONSTRAINT "AssetAcquisition_acquisitionJournalEntryId_fkey" FOREIGN KEY ("acquisitionJournalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetUnit" ADD CONSTRAINT "AssetUnit_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "AssetAcquisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
