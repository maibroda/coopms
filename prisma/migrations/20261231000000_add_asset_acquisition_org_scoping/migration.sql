-- AlterTable
ALTER TABLE "AssetAcquisition" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetAllocation" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetAllocationOwner" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetApplication" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetCancellation" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetDocument" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetInstalment" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetOwnershipRecord" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetPayment" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetPurchaseSettings" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AssetUnit" ADD COLUMN     "organizationId" TEXT;

-- CreateIndex
CREATE INDEX "AssetAcquisition_organizationId_idx" ON "AssetAcquisition"("organizationId");

-- CreateIndex
CREATE INDEX "AssetAllocation_organizationId_idx" ON "AssetAllocation"("organizationId");

-- CreateIndex
CREATE INDEX "AssetAllocationOwner_organizationId_idx" ON "AssetAllocationOwner"("organizationId");

-- CreateIndex
CREATE INDEX "AssetApplication_organizationId_idx" ON "AssetApplication"("organizationId");

-- CreateIndex
CREATE INDEX "AssetCancellation_organizationId_idx" ON "AssetCancellation"("organizationId");

-- CreateIndex
CREATE INDEX "AssetDocument_organizationId_idx" ON "AssetDocument"("organizationId");

-- CreateIndex
CREATE INDEX "AssetInstalment_organizationId_idx" ON "AssetInstalment"("organizationId");

-- CreateIndex
CREATE INDEX "AssetOwnershipRecord_organizationId_idx" ON "AssetOwnershipRecord"("organizationId");

-- CreateIndex
CREATE INDEX "AssetPayment_organizationId_idx" ON "AssetPayment"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "AssetPurchaseSettings_organizationId_key" ON "AssetPurchaseSettings"("organizationId");

-- CreateIndex
CREATE INDEX "AssetUnit_organizationId_idx" ON "AssetUnit"("organizationId");

