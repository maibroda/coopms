-- CreateEnum
CREATE TYPE "AssetPaymentFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'QUARTERLY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "AssetInstalmentKind" AS ENUM ('ADMIN_CHARGE', 'DEPOSIT', 'INSTALMENT');

-- CreateEnum
CREATE TYPE "AssetInstalmentStatus" AS ENUM ('PENDING', 'PARTIALLY_PAID', 'PAID');

-- CreateEnum
CREATE TYPE "AssetPaymentChannel" AS ENUM ('CASH', 'BANK_TRANSFER', 'CHEQUE', 'OTHER');

-- AlterTable
ALTER TABLE "AssetAllocation" ADD COLUMN     "adminChargeAmount" DECIMAL(14,2),
ADD COLUMN     "costBasis" DECIMAL(14,2),
ADD COLUMN     "customIntervalDays" INTEGER,
ADD COLUMN     "depositAmount" DECIMAL(14,2),
ADD COLUMN     "frequency" "AssetPaymentFrequency",
ADD COLUMN     "interestRate" DECIMAL(5,2),
ADD COLUMN     "numberOfInstalments" INTEGER,
ADD COLUMN     "outstandingBalance" DECIMAL(14,2),
ADD COLUMN     "periodicInstalment" DECIMAL(14,2),
ADD COLUMN     "scheduleGeneratedAt" TIMESTAMP(3),
ADD COLUMN     "scheduleGeneratedById" TEXT,
ADD COLUMN     "scheduleJournalEntryId" TEXT,
ADD COLUMN     "scheduleStartDate" TIMESTAMP(3),
ADD COLUMN     "totalInterest" DECIMAL(14,2),
ADD COLUMN     "totalPayable" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "AssetPurchaseSettings" ADD COLUMN     "adminChargePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "defaultInterestRatePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "earlyRepaymentDiscountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "gracePeriodDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "latePenaltyRatePercent" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "AssetInstalment" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "periodIndex" INTEGER NOT NULL,
    "kind" "AssetInstalmentKind" NOT NULL DEFAULT 'INSTALMENT',
    "dueDate" TIMESTAMP(3) NOT NULL,
    "principalDue" DECIMAL(14,2) NOT NULL,
    "interestDue" DECIMAL(14,2) NOT NULL,
    "amountDue" DECIMAL(14,2) NOT NULL,
    "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "penaltyAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "AssetInstalmentStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetInstalment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetPayment" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "principal" DECIMAL(14,2) NOT NULL,
    "interest" DECIMAL(14,2) NOT NULL,
    "discountApplied" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "channel" "AssetPaymentChannel" NOT NULL,
    "reference" TEXT,
    "destinationAccountId" TEXT NOT NULL,
    "journalEntryId" TEXT,
    "balanceAfter" DECIMAL(14,2) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssetInstalment_allocationId_idx" ON "AssetInstalment"("allocationId");

-- CreateIndex
CREATE INDEX "AssetInstalment_dueDate_idx" ON "AssetInstalment"("dueDate");

-- CreateIndex
CREATE INDEX "AssetInstalment_status_idx" ON "AssetInstalment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AssetInstalment_allocationId_periodIndex_key" ON "AssetInstalment"("allocationId", "periodIndex");

-- CreateIndex
CREATE UNIQUE INDEX "AssetPayment_reference_key" ON "AssetPayment"("reference");

-- CreateIndex
CREATE INDEX "AssetPayment_allocationId_idx" ON "AssetPayment"("allocationId");

-- AddForeignKey
ALTER TABLE "AssetAllocation" ADD CONSTRAINT "AssetAllocation_scheduleJournalEntryId_fkey" FOREIGN KEY ("scheduleJournalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetInstalment" ADD CONSTRAINT "AssetInstalment_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "AssetAllocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetPayment" ADD CONSTRAINT "AssetPayment_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "AssetAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetPayment" ADD CONSTRAINT "AssetPayment_destinationAccountId_fkey" FOREIGN KEY ("destinationAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetPayment" ADD CONSTRAINT "AssetPayment_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
