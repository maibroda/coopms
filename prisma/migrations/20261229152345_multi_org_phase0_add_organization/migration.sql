-- CreateEnum
CREATE TYPE "OrganizationStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "ApiKey" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "BalanceImport" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "BalanceImportRow" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "BankAccount" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "BankAccountBalance" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "Complaint" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "ComplaintNote" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "Contribution" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "CooperativeSettings" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "DeductionScheduleRun" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "DividendAllocation" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "DividendAllocationScenario" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "DividendClaim" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "DividendScenarioAllocation" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "DividendScenarioSnapshot" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "FinancialYearClose" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "FixedAsset" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "JournalEntry" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "JournalEntryLine" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "LoanProduct" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "LoanRepayment" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "NotificationDelivery" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "NotificationEvent" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "PasswordResetToken" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "PaymentClaim" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "ProductRepayment" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "ProductSale" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "ShareCapitalContribution" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "SurplusDeclaration" ADD COLUMN     "organizationId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isSuperuser" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "organizationId" TEXT;

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "OrganizationStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE INDEX "Account_organizationId_idx" ON "Account"("organizationId");

-- CreateIndex
CREATE INDEX "ApiKey_organizationId_idx" ON "ApiKey"("organizationId");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_idx" ON "AuditLog"("organizationId");

-- CreateIndex
CREATE INDEX "BalanceImport_organizationId_idx" ON "BalanceImport"("organizationId");

-- CreateIndex
CREATE INDEX "BalanceImportRow_organizationId_idx" ON "BalanceImportRow"("organizationId");

-- CreateIndex
CREATE INDEX "BankAccount_organizationId_idx" ON "BankAccount"("organizationId");

-- CreateIndex
CREATE INDEX "BankAccountBalance_organizationId_idx" ON "BankAccountBalance"("organizationId");

-- CreateIndex
CREATE INDEX "Complaint_organizationId_idx" ON "Complaint"("organizationId");

-- CreateIndex
CREATE INDEX "ComplaintNote_organizationId_idx" ON "ComplaintNote"("organizationId");

-- CreateIndex
CREATE INDEX "Contribution_organizationId_idx" ON "Contribution"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "CooperativeSettings_organizationId_key" ON "CooperativeSettings"("organizationId");

-- CreateIndex
CREATE INDEX "DeductionScheduleRun_organizationId_idx" ON "DeductionScheduleRun"("organizationId");

-- CreateIndex
CREATE INDEX "DividendAllocation_organizationId_idx" ON "DividendAllocation"("organizationId");

-- CreateIndex
CREATE INDEX "DividendAllocationScenario_organizationId_idx" ON "DividendAllocationScenario"("organizationId");

-- CreateIndex
CREATE INDEX "DividendScenarioAllocation_organizationId_idx" ON "DividendScenarioAllocation"("organizationId");

-- CreateIndex
CREATE INDEX "DividendScenarioSnapshot_organizationId_idx" ON "DividendScenarioSnapshot"("organizationId");

-- CreateIndex
CREATE INDEX "Expense_organizationId_idx" ON "Expense"("organizationId");

-- CreateIndex
CREATE INDEX "FinancialYearClose_organizationId_idx" ON "FinancialYearClose"("organizationId");

-- CreateIndex
CREATE INDEX "FixedAsset_organizationId_idx" ON "FixedAsset"("organizationId");

-- CreateIndex
CREATE INDEX "JournalEntry_organizationId_idx" ON "JournalEntry"("organizationId");

-- CreateIndex
CREATE INDEX "JournalEntryLine_organizationId_idx" ON "JournalEntryLine"("organizationId");

-- CreateIndex
CREATE INDEX "Loan_organizationId_idx" ON "Loan"("organizationId");

-- CreateIndex
CREATE INDEX "LoanProduct_organizationId_idx" ON "LoanProduct"("organizationId");

-- CreateIndex
CREATE INDEX "LoanRepayment_organizationId_idx" ON "LoanRepayment"("organizationId");

-- CreateIndex
CREATE INDEX "Member_organizationId_idx" ON "Member"("organizationId");

-- CreateIndex
CREATE INDEX "NotificationDelivery_organizationId_idx" ON "NotificationDelivery"("organizationId");

-- CreateIndex
CREATE INDEX "NotificationEvent_organizationId_idx" ON "NotificationEvent"("organizationId");

-- CreateIndex
CREATE INDEX "PasswordResetToken_organizationId_idx" ON "PasswordResetToken"("organizationId");

-- CreateIndex
CREATE INDEX "PaymentClaim_organizationId_idx" ON "PaymentClaim"("organizationId");

-- CreateIndex
CREATE INDEX "ProductRepayment_organizationId_idx" ON "ProductRepayment"("organizationId");

-- CreateIndex
CREATE INDEX "ProductSale_organizationId_idx" ON "ProductSale"("organizationId");

-- CreateIndex
CREATE INDEX "ShareCapitalContribution_organizationId_idx" ON "ShareCapitalContribution"("organizationId");

-- CreateIndex
CREATE INDEX "SurplusDeclaration_organizationId_idx" ON "SurplusDeclaration"("organizationId");

-- CreateIndex
CREATE INDEX "User_organizationId_idx" ON "User"("organizationId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

