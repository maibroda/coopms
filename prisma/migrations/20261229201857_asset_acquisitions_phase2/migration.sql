-- CreateEnum
CREATE TYPE "AssetApplicationStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'WAITLISTED', 'ALLOCATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AssetAllocationStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateTable
CREATE TABLE "AssetPurchaseSettings" (
    "id" TEXT NOT NULL,
    "minMembershipMonths" INTEGER NOT NULL DEFAULT 6,
    "minSavingsBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "blockIfLoanDefaulted" BOOLEAN NOT NULL DEFAULT true,
    "minDepositPercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "maxInstalmentMonths" INTEGER NOT NULL DEFAULT 60,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetPurchaseSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetApplication" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "unitsRequested" INTEGER NOT NULL DEFAULT 1,
    "proposedDepositAmount" DECIMAL(14,2),
    "applicantNote" TEXT,
    "status" "AssetApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "waitlistNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetAllocation" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "sellingPrice" DECIMAL(14,2) NOT NULL,
    "status" "AssetAllocationStatus" NOT NULL DEFAULT 'ACTIVE',
    "allocatedById" TEXT NOT NULL,
    "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetAllocationOwner" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "sharePercent" DECIMAL(5,2) NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetAllocationOwner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssetApplication_assetId_idx" ON "AssetApplication"("assetId");

-- CreateIndex
CREATE INDEX "AssetApplication_memberId_idx" ON "AssetApplication"("memberId");

-- CreateIndex
CREATE INDEX "AssetApplication_status_idx" ON "AssetApplication"("status");

-- CreateIndex
CREATE INDEX "AssetAllocation_applicationId_idx" ON "AssetAllocation"("applicationId");

-- CreateIndex
CREATE INDEX "AssetAllocation_unitId_idx" ON "AssetAllocation"("unitId");

-- CreateIndex
CREATE INDEX "AssetAllocation_status_idx" ON "AssetAllocation"("status");

-- CreateIndex
CREATE INDEX "AssetAllocationOwner_memberId_idx" ON "AssetAllocationOwner"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "AssetAllocationOwner_allocationId_memberId_key" ON "AssetAllocationOwner"("allocationId", "memberId");

-- AddForeignKey
ALTER TABLE "AssetApplication" ADD CONSTRAINT "AssetApplication_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "AssetAcquisition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetApplication" ADD CONSTRAINT "AssetApplication_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAllocation" ADD CONSTRAINT "AssetAllocation_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "AssetApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAllocation" ADD CONSTRAINT "AssetAllocation_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "AssetUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAllocationOwner" ADD CONSTRAINT "AssetAllocationOwner_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "AssetAllocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetAllocationOwner" ADD CONSTRAINT "AssetAllocationOwner_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
