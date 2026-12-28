-- CreateEnum
CREATE TYPE "FixedAssetStatus" AS ENUM ('ACTIVE', 'DISPOSED');

-- AlterTable
ALTER TABLE "FixedAsset" ADD COLUMN     "acquisitionJournalEntryId" TEXT,
ADD COLUMN     "disposalDate" TIMESTAMP(3),
ADD COLUMN     "disposalJournalEntryId" TEXT,
ADD COLUMN     "disposalProceeds" DECIMAL(14,2),
ADD COLUMN     "fundingSourceAccountId" TEXT,
ADD COLUMN     "fundingSourceNote" TEXT,
ADD COLUMN     "status" "FixedAssetStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateIndex
CREATE INDEX "FixedAsset_status_idx" ON "FixedAsset"("status");

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_fundingSourceAccountId_fkey" FOREIGN KEY ("fundingSourceAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_acquisitionJournalEntryId_fkey" FOREIGN KEY ("acquisitionJournalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_disposalJournalEntryId_fkey" FOREIGN KEY ("disposalJournalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
