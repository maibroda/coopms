-- AlterTable
ALTER TABLE "FinancialYearClose" ADD COLUMN     "membersSpecialSavingsBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "otherLoanBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;
