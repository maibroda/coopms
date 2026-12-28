-- CreateEnum
CREATE TYPE "FinancialYearCloseStatus" AS ENUM ('DRAFT', 'APPROVED');

-- AlterTable
ALTER TABLE "CooperativeSettings" ADD COLUMN     "legacyEducationFundOpeningBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "legacyReserveFundOpeningBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankAccountBalance" (
    "id" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankAccountBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialYearClose" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "salesOfCommodities" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "purchasesOfCommodities" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "closingStock" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "landLoanBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "landInterestIncome" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "landDepositBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "priorYearSavingsOpening" DECIMAL(14,2),
    "priorYearSavingsEnd" DECIMAL(14,2),
    "priorYearSavingsWithdrawals" DECIMAL(14,2),
    "priorYearLoansOpening" DECIMAL(14,2),
    "priorYearLoansGranted" DECIMAL(14,2),
    "priorYearLoansEnd" DECIMAL(14,2),
    "status" "FinancialYearCloseStatus" NOT NULL DEFAULT 'DRAFT',
    "closedById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialYearClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankAccount_isActive_idx" ON "BankAccount"("isActive");

-- CreateIndex
CREATE INDEX "BankAccountBalance_year_idx" ON "BankAccountBalance"("year");

-- CreateIndex
CREATE UNIQUE INDEX "BankAccountBalance_bankAccountId_year_key" ON "BankAccountBalance"("bankAccountId", "year");

-- CreateIndex
CREATE INDEX "Expense_year_idx" ON "Expense"("year");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialYearClose_year_key" ON "FinancialYearClose"("year");

-- CreateIndex
CREATE INDEX "FinancialYearClose_status_idx" ON "FinancialYearClose"("status");

-- AddForeignKey
ALTER TABLE "BankAccountBalance" ADD CONSTRAINT "BankAccountBalance_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
