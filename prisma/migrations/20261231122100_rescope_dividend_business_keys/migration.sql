-- DropIndex
DROP INDEX "DividendAllocationScenario_key_key";

-- DropIndex
DROP INDEX "DividendClaim_claimReference_key";

-- DropIndex
DROP INDEX "SurplusDeclaration_year_key";

-- CreateIndex
CREATE UNIQUE INDEX "DividendAllocationScenario_organizationId_key_key" ON "DividendAllocationScenario"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "DividendClaim_organizationId_claimReference_key" ON "DividendClaim"("organizationId", "claimReference");

-- CreateIndex
CREATE UNIQUE INDEX "SurplusDeclaration_organizationId_year_key" ON "SurplusDeclaration"("organizationId", "year");
