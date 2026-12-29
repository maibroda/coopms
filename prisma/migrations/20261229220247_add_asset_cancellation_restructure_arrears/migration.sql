-- CreateEnum
CREATE TYPE "AssetCancellationStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "AssetAllocationStatus" ADD VALUE 'COMPLETED';

-- AlterEnum
ALTER TYPE "AssetInstalmentStatus" ADD VALUE 'SUPERSEDED';

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'ASSET_INSTALMENT_OVERDUE';

-- AlterTable
ALTER TABLE "AssetAllocation" ADD COLUMN     "lastArrearsNotifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AssetPurchaseSettings" ADD COLUMN     "cancellationChargePercent" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "AssetCancellation" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "status" "AssetCancellationStatus" NOT NULL DEFAULT 'PROPOSED',
    "reason" TEXT NOT NULL,
    "totalPaidAtProposal" DECIMAL(14,2) NOT NULL,
    "outstandingBalanceAtProposal" DECIMAL(14,2) NOT NULL,
    "proposedForfeitAmount" DECIMAL(14,2) NOT NULL,
    "proposedRefundAmount" DECIMAL(14,2) NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "finalForfeitAmount" DECIMAL(14,2),
    "finalRefundAmount" DECIMAL(14,2),
    "refundAccountId" TEXT,
    "refundJournalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetCancellation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssetCancellation_allocationId_idx" ON "AssetCancellation"("allocationId");

-- CreateIndex
CREATE INDEX "AssetCancellation_status_idx" ON "AssetCancellation"("status");

-- AddForeignKey
ALTER TABLE "AssetCancellation" ADD CONSTRAINT "AssetCancellation_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "AssetAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetCancellation" ADD CONSTRAINT "AssetCancellation_refundAccountId_fkey" FOREIGN KEY ("refundAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetCancellation" ADD CONSTRAINT "AssetCancellation_refundJournalEntryId_fkey" FOREIGN KEY ("refundJournalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
