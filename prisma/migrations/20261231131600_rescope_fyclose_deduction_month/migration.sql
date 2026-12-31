-- DropIndex
DROP INDEX "DeductionScheduleRun_month_key";

-- DropIndex
DROP INDEX "FinancialYearClose_year_key";

-- CreateIndex
CREATE UNIQUE INDEX "DeductionScheduleRun_organizationId_month_key" ON "DeductionScheduleRun"("organizationId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialYearClose_organizationId_year_key" ON "FinancialYearClose"("organizationId", "year");
