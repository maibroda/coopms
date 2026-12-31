
-- DropIndex
DROP INDEX "Account_code_key";

-- DropIndex
DROP INDEX "Member_membershipNumber_key";

-- CreateIndex
CREATE UNIQUE INDEX "Account_organizationId_code_key" ON "Account"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Member_organizationId_membershipNumber_key" ON "Member"("organizationId", "membershipNumber");

