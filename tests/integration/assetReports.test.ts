import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember, type MemberInput } from "@/lib/services/members";
import { registerAsset, submitForApproval, approveAcquisition } from "@/lib/services/assetAcquisitions";
import { createAssetApplication, approveApplication } from "@/lib/services/assetApplications";
import { allocateAsset } from "@/lib/services/assetAllocations";
import { generateInstalmentSchedule, recordAssetPayment } from "@/lib/services/assetPayments";
import { updateAssetPurchaseSettings, type AssetPurchaseSettingsValue } from "@/lib/services/settings";
import {
  getAssetSummaryReport,
  getMemberAssetPurchaseReport,
  getInstalmentCollectionReport,
  getAssetAllocationReport,
  getAssetFinancialReport,
} from "@/lib/services/assetReports";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Asset acquisition reports — summary, member purchase, collection, allocation, financial", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberCtx: Ctx;
  let bankAccountId: string;
  let memberCounter = 0;

  const baseSettings: Omit<AssetPurchaseSettingsValue, "id"> = {
    minMembershipMonths: 0,
    minSavingsBalance: 0,
    blockIfLoanDefaulted: true,
    minDepositPercent: 10,
    maxInstalmentMonths: 60,
    defaultInterestRatePercent: 0,
    adminChargePercent: 0,
    latePenaltyRatePercent: 0,
    gracePeriodDays: 0,
    earlyRepaymentDiscountPercent: 0,
    cancellationChargePercent: 0,
  };

  function memberInput(overrides: Partial<MemberInput> = {}): MemberInput {
    memberCounter += 1;
    return {
      firstName: "AY",
      lastName: `Report Test Member ${memberCounter}`,
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 500_000,
      email: `ay-report-test-member-${memberCounter}@test.local`,
      ...overrides,
    };
  }

  let allocationId: string;
  let memberId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.assetCancellation.deleteMany(),
      db.assetPayment.deleteMany(),
      db.assetInstalment.deleteMany(),
      db.assetOwnershipRecord.deleteMany(),
      db.assetAllocationOwner.deleteMany(),
      db.assetAllocation.deleteMany(),
      db.assetApplication.deleteMany(),
      db.assetUnit.deleteMany(),
      db.assetAcquisition.deleteMany(),
      db.auditLog.deleteMany(),
      db.member.deleteMany({ where: { email: { contains: "ay-report-test-" } } }),
      db.user.deleteMany({ where: { email: { contains: "ay-report-test-" } } }),
      // JournalEntryLine history is never deleted by anything else, and the 2099 window below is
      // a *read* filter, not a cleanup rule — a prior run's own postings in that same window would
      // otherwise double up with this run's, inflating the financial-report test's totals.
      db.journalEntry.deleteMany({ where: { entryDate: { gte: new Date("2099-01-01"), lte: new Date("2099-12-31") } } }),
    ]);
    const admin = await createUser({ email: "ay-report-test-admin@test.local", password: "Password123!", name: "AY Report Test Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "ay-report-test-treasurer@test.local", password: "Password123!", name: "AY Report Test Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    await updateAssetPurchaseSettings(adminCtx, baseSettings);
    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;

    const asset = await registerAsset(treasurerCtx, {
      title: "AY Report Test Asset",
      category: "RESIDENTIAL_BUILDING",
      acquisitionCost: 8_000_000,
      acquisitionExpenses: 0,
      sellingPrice: 10_000_000,
      totalUnits: 1,
      acquisitionDate: new Date("2026-01-01"),
      fundingSourceAccountId: bankAccountId,
    });
    await submitForApproval(treasurerCtx, asset.id);
    const approved = await approveAcquisition(adminCtx, asset.id);
    const member = await createMember(adminCtx, memberInput());
    memberId = member.id;
    const memberUser = await createUser({ email: "ay-report-test-member-user@test.local", password: "Password123!", name: "AY Report Test Member User", role: "MEMBER" });
    memberCtx = { userId: memberUser.id, role: "MEMBER", name: memberUser.name, email: memberUser.email };

    const application = await createAssetApplication(treasurerCtx, { assetId: approved.id, memberId: member.id });
    await approveApplication(adminCtx, application.id);
    const full = await db.assetAcquisition.findUniqueOrThrow({ where: { id: approved.id }, include: { units: true } });
    const [allocation] = await allocateAsset(adminCtx, { applicationId: application.id, unitIds: [full.units[0].id] });
    allocationId = allocation.id;

    // Distinctive, far-future dates so the financial report test below (which reads cumulative,
    // never-deleted JournalEntryLine history) can isolate this run's own postings from every
    // other test file's historical journal entries with a tight date window.
    await generateInstalmentSchedule(adminCtx, allocationId, {
      depositAmount: 1_000_000,
      interestRate: 0,
      frequency: "MONTHLY",
      numberOfInstalments: 9,
      startDate: new Date("2099-06-01"),
    });
    await recordAssetPayment(adminCtx, allocationId, {
      amount: 1_000_000,
      paidOn: "2099-06-15",
      channel: "BANK_TRANSFER",
      destinationAccountId: bankAccountId,
    });
  });

  afterAll(async () => {
    await db.assetCancellation.deleteMany();
    await db.assetPayment.deleteMany();
    await db.assetInstalment.deleteMany();
    await db.assetOwnershipRecord.deleteMany();
    await db.assetAllocationOwner.deleteMany();
    await db.assetAllocation.deleteMany();
    await db.assetApplication.deleteMany();
    await db.assetUnit.deleteMany();
    await db.assetAcquisition.deleteMany();
    await db.journalEntry.deleteMany({ where: { entryDate: { gte: new Date("2099-01-01"), lte: new Date("2099-12-31") } } });
    await db.$disconnect();
  });

  it("summarizes the asset's units, cost, selling price, collected and outstanding", async () => {
    const report = await getAssetSummaryReport(adminCtx, {});
    const row = report.items.find((r) => r.title === "AY Report Test Asset");
    expect(row).toBeDefined();
    expect(row!.totalUnits).toBe(1);
    expect(row!.unitsAllocated).toBe(1);
    expect(row!.unitsAvailable).toBe(0);
    expect(row!.acquisitionCost).toBe(8_000_000);
    expect(row!.sellingPrice).toBe(10_000_000);
    expect(row!.totalCollected).toBe(1_000_000);
    expect(row!.totalOutstanding).toBe(9_000_000);
  });

  it("rolls up a member's committed/paid/outstanding across their allocations", async () => {
    const report = await getMemberAssetPurchaseReport(adminCtx, { memberId });
    expect(report.items).toHaveLength(1);
    const row = report.items[0];
    expect(row.unitsHeld).toBe(1);
    expect(row.totalCommitted).toBe(10_000_000);
    expect(row.totalPaid).toBe(1_000_000);
    expect(row.totalOutstanding).toBe(9_000_000);
  });

  it("lists the recorded payment with its principal/interest split and totals", async () => {
    const report = await getInstalmentCollectionReport(adminCtx, {});
    expect(report.items).toHaveLength(1);
    const row = report.items[0];
    expect(row.amount).toBe(1_000_000);
    expect(row.assetTitle).toBe("AY Report Test Asset");
    expect(report.totals.amount).toBe(1_000_000);
  });

  it("shows the allocation's schedule totals and outstanding balance", async () => {
    const report = await getAssetAllocationReport(adminCtx, {});
    const row = report.items.find((r) => r.allocationId === allocationId);
    expect(row).toBeDefined();
    expect(row!.status).toBe("ACTIVE");
    expect(row!.sellingPrice).toBe(10_000_000);
    expect(row!.outstandingBalance).toBe(9_000_000);
  });

  it("aggregates ledger movement on the module's own account codes, net of the recorded payment", async () => {
    const report = await getAssetFinancialReport(adminCtx, { from: "2099-01-01", to: "2099-12-31" });
    const receivable = report.lines.find((l) => l.code === "1090");
    expect(receivable).toBeDefined();
    // Debit 10,000,000 (schedule generation, 0% interest/admin charge) less credit 1,000,000 (the one payment) = 9,000,000 outstanding.
    expect(receivable!.debit - receivable!.credit).toBeCloseTo(9_000_000, 2);
    const propertyHeldForSale = report.lines.find((l) => l.code === "1080");
    expect(propertyHeldForSale).toBeDefined();
    expect(propertyHeldForSale!.credit).toBe(8_000_000);
  });

  it("denies report access to a role without reports.view", async () => {
    await expect(getAssetSummaryReport(memberCtx, {})).rejects.toThrow(ForbiddenError);
  });
});
