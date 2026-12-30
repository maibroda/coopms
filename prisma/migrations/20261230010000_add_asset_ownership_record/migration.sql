-- CreateEnum
CREATE TYPE "AssetOwnershipStage" AS ENUM ('ALLOCATED', 'DEPOSIT_PAID', 'INSTALMENT_IN_PROGRESS', 'FULLY_PAID', 'OWNERSHIP_PENDING_DOCUMENTATION', 'OWNERSHIP_TRANSFERRED', 'CLOSED');

-- CreateTable
CREATE TABLE "AssetOwnershipRecord" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "stage" "AssetOwnershipStage" NOT NULL DEFAULT 'ALLOCATED',
    "stageUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transferredById" TEXT,
    "transferredAt" TIMESTAMP(3),
    "transferNote" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetOwnershipRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssetOwnershipRecord_allocationId_key" ON "AssetOwnershipRecord"("allocationId");

-- CreateIndex
CREATE INDEX "AssetOwnershipRecord_stage_idx" ON "AssetOwnershipRecord"("stage");

-- AddForeignKey
ALTER TABLE "AssetOwnershipRecord" ADD CONSTRAINT "AssetOwnershipRecord_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "AssetAllocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
