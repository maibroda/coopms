-- Phase 0 data migration: create the single Organization row (named from the existing
-- CooperativeSettings.orgName — there is exactly one cooperative in this deployment today)
-- and backfill every table's new nullable organizationId column to it. No behavior change:
-- every page continues to read/write the same rows, now all tagged with the same org.
DO $$
DECLARE
  v_org_id TEXT;
  v_org_name TEXT;
  v_slug TEXT;
BEGIN
  SELECT "orgName" INTO v_org_name FROM "CooperativeSettings" LIMIT 1;
  IF v_org_name IS NULL THEN
    v_org_name := 'Staff Cooperative';
  END IF;

  v_slug := lower(regexp_replace(v_org_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF v_slug = '' THEN
    v_slug := 'org';
  END IF;

  v_org_id := replace(gen_random_uuid()::text, '-', '');

  INSERT INTO "Organization" (id, name, slug, status, "createdAt")
  VALUES (v_org_id, v_org_name, v_slug, 'ACTIVE', now());

  UPDATE "User" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "Member" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "Contribution" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "ShareCapitalContribution" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "Loan" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "LoanRepayment" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "ProductSale" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "ProductRepayment" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "DeductionScheduleRun" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "BalanceImport" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "BalanceImportRow" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "ApiKey" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "AuditLog" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "PaymentClaim" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "CooperativeSettings" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "LoanProduct" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "PasswordResetToken" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "SurplusDeclaration" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "DividendAllocation" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "DividendAllocationScenario" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "DividendScenarioSnapshot" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "DividendScenarioAllocation" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "DividendClaim" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "NotificationEvent" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "BankAccount" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "BankAccountBalance" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "Expense" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "FinancialYearClose" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "FixedAsset" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "Complaint" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "ComplaintNote" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "Account" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "JournalEntry" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "JournalEntryLine" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
  UPDATE "NotificationDelivery" SET "organizationId" = v_org_id WHERE "organizationId" IS NULL;
END $$;
