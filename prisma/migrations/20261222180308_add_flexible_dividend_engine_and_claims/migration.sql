-- CreateEnum
CREATE TYPE "ContributionSource" AS ENUM ('PAYROLL', 'MANUAL', 'DIVIDEND_REINVESTMENT');

-- CreateEnum
CREATE TYPE "DividendCalculationBasis" AS ENUM ('SAVINGS_AVERAGE', 'SAVINGS_TOTAL', 'SAVINGS_MONTHLY_AVG', 'SAVINGS_CLOSING', 'LOAN_REPAYMENT_PRINCIPAL', 'LOAN_REPAYMENT_INTEREST', 'LOAN_REPAYMENT_TOTAL', 'SHARE_CAPITAL_AVERAGE', 'SHARE_CAPITAL_TOTAL', 'SHARE_CAPITAL_MONTHLY_AVG', 'SHARE_CAPITAL_CLOSING');

-- CreateEnum
CREATE TYPE "InactiveMemberTreatment" AS ENUM ('INCLUDE', 'EXCLUDE');

-- CreateEnum
CREATE TYPE "NewJoinerTreatment" AS ENUM ('PRORATE', 'FULL', 'EXCLUDE');

-- CreateEnum
CREATE TYPE "DividendClaimStatus" AS ENUM ('AWAITING_CLAIM', 'CLAIMED', 'PENDING_VERIFICATION', 'APPROVED_FOR_PAYMENT', 'PAYMENT_PROCESSING', 'PAID', 'REINVESTED', 'EXPIRED_REINVESTED', 'CANCELLED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "DividendPaymentMethod" AS ENUM ('BANK', 'REINVEST');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('DIVIDEND_DECLARED', 'DIVIDEND_CLAIM_REMINDER', 'DIVIDEND_CLAIM_CONFIRMATION', 'DIVIDEND_PAYMENT_PROCESSING', 'DIVIDEND_PAYMENT_CONFIRMATION', 'DIVIDEND_REINVESTMENT', 'DIVIDEND_APPROVAL_NEEDED', 'DIVIDEND_PAYMENT_PENDING_STAFF', 'DIVIDEND_PAYMENT_FAILED', 'DIVIDEND_RECONCILIATION_NEEDED');

-- AlterEnum
ALTER TYPE "BalanceCode" ADD VALUE 'SHARE_CAPITAL';

-- AlterTable
ALTER TABLE "Contribution" ADD COLUMN     "source" "ContributionSource" NOT NULL DEFAULT 'PAYROLL';

-- AlterTable
ALTER TABLE "DividendAllocation" ALTER COLUMN "eligibleSavings" DROP NOT NULL,
ALTER COLUMN "eligibleRepayments" DROP NOT NULL,
ALTER COLUMN "savingsDividend" DROP NOT NULL,
ALTER COLUMN "repaymentDividend" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "openingShareCapitalBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SurplusDeclaration" ADD COLUMN     "claimDeadline" TIMESTAMP(3),
ADD COLUMN     "reminderStage1Days" INTEGER,
ADD COLUMN     "reminderStage2Days" INTEGER,
ADD COLUMN     "reminderStage3Days" INTEGER,
ALTER COLUMN "dividendSavingsRatio" DROP NOT NULL,
ALTER COLUMN "dividendRepaymentRatio" DROP NOT NULL,
ALTER COLUMN "dividendSavingsPool" DROP NOT NULL,
ALTER COLUMN "dividendRepaymentPool" DROP NOT NULL,
ALTER COLUMN "totalEligibleSavings" DROP NOT NULL,
ALTER COLUMN "totalEligibleRepayments" DROP NOT NULL,
ALTER COLUMN "unallocatedRepaymentPool" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ShareCapitalContribution" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShareCapitalContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DividendAllocationScenario" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "percentage" DECIMAL(5,4) NOT NULL,
    "calculationBasis" "DividendCalculationBasis" NOT NULL,
    "minQualifyingBalance" DECIMAL(14,2),
    "inactiveMemberTreatment" "InactiveMemberTreatment" NOT NULL DEFAULT 'EXCLUDE',
    "newJoinerTreatment" "NewJoinerTreatment" NOT NULL DEFAULT 'PRORATE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DividendAllocationScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DividendScenarioSnapshot" (
    "id" TEXT NOT NULL,
    "declarationId" TEXT NOT NULL,
    "scenarioKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "calculationBasis" "DividendCalculationBasis" NOT NULL,
    "percentage" DECIMAL(5,4) NOT NULL,
    "poolAmount" DECIMAL(14,2) NOT NULL,
    "totalEligibleBasis" DECIMAL(14,2) NOT NULL,
    "unallocatedPool" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DividendScenarioSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DividendScenarioAllocation" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "scenarioKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "eligibleBasisValue" DECIMAL(14,2) NOT NULL,
    "allocatedAmount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "DividendScenarioAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DividendClaim" (
    "id" TEXT NOT NULL,
    "declarationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" "DividendClaimStatus" NOT NULL DEFAULT 'AWAITING_CLAIM',
    "claimDeadline" TIMESTAMP(3) NOT NULL,
    "paymentMethod" "DividendPaymentMethod",
    "bankName" TEXT,
    "bankAccountNumber" TEXT,
    "bankAccountName" TEXT,
    "claimReference" TEXT,
    "claimedAt" TIMESTAMP(3),
    "paymentReference" TEXT,
    "paymentDate" TIMESTAMP(3),
    "processedById" TEXT,
    "proofOfPaymentNote" TEXT,
    "disputeNote" TEXT,
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DividendClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "linkHref" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShareCapitalContribution_month_idx" ON "ShareCapitalContribution"("month");

-- CreateIndex
CREATE UNIQUE INDEX "ShareCapitalContribution_memberId_month_key" ON "ShareCapitalContribution"("memberId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "DividendAllocationScenario_key_key" ON "DividendAllocationScenario"("key");

-- CreateIndex
CREATE INDEX "DividendAllocationScenario_isActive_idx" ON "DividendAllocationScenario"("isActive");

-- CreateIndex
CREATE INDEX "DividendScenarioSnapshot_declarationId_idx" ON "DividendScenarioSnapshot"("declarationId");

-- CreateIndex
CREATE UNIQUE INDEX "DividendScenarioSnapshot_declarationId_scenarioKey_key" ON "DividendScenarioSnapshot"("declarationId", "scenarioKey");

-- CreateIndex
CREATE INDEX "DividendScenarioAllocation_allocationId_idx" ON "DividendScenarioAllocation"("allocationId");

-- CreateIndex
CREATE UNIQUE INDEX "DividendScenarioAllocation_allocationId_scenarioKey_key" ON "DividendScenarioAllocation"("allocationId", "scenarioKey");

-- CreateIndex
CREATE UNIQUE INDEX "DividendClaim_claimReference_key" ON "DividendClaim"("claimReference");

-- CreateIndex
CREATE INDEX "DividendClaim_declarationId_idx" ON "DividendClaim"("declarationId");

-- CreateIndex
CREATE INDEX "DividendClaim_memberId_idx" ON "DividendClaim"("memberId");

-- CreateIndex
CREATE INDEX "DividendClaim_status_idx" ON "DividendClaim"("status");

-- CreateIndex
CREATE UNIQUE INDEX "DividendClaim_declarationId_memberId_key" ON "DividendClaim"("declarationId", "memberId");

-- CreateIndex
CREATE INDEX "NotificationEvent_userId_readAt_idx" ON "NotificationEvent"("userId", "readAt");

-- CreateIndex
CREATE INDEX "NotificationEvent_createdAt_idx" ON "NotificationEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "ShareCapitalContribution" ADD CONSTRAINT "ShareCapitalContribution_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DividendScenarioSnapshot" ADD CONSTRAINT "DividendScenarioSnapshot_declarationId_fkey" FOREIGN KEY ("declarationId") REFERENCES "SurplusDeclaration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DividendScenarioAllocation" ADD CONSTRAINT "DividendScenarioAllocation_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "DividendAllocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DividendClaim" ADD CONSTRAINT "DividendClaim_declarationId_fkey" FOREIGN KEY ("declarationId") REFERENCES "SurplusDeclaration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DividendClaim" ADD CONSTRAINT "DividendClaim_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationEvent" ADD CONSTRAINT "NotificationEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
