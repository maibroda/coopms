import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember, type MemberInput } from "@/lib/services/members";
import { registerAsset, submitForApproval, approveAcquisition } from "@/lib/services/assetAcquisitions";
import {
  checkAssetPurchaseEligibility,
  requestAssetApplication,
  createAssetApplication,
  approveApplication,
  rejectApplication,
  waitlistApplication,
  getApplication,
} from "@/lib/services/assetApplications";
import { allocateAsset, cancelAllocation, getAllocation } from "@/lib/services/assetAllocations";
import { updateAssetPurchaseSettings } from "@/lib/services/settings";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Asset applications and allocations — eligibility, review, joint ownership", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let bankAccountId: string;
  let memberCounter = 0;

  function memberInput(overrides: Partial<MemberInput> = {}): MemberInput {
    memberCounter += 1;
    return {
      firstName: "AP",
      lastName: `Test Member ${memberCounter}`,
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 500_000,
      email: `ap-test-member-${memberCounter}@test.local`,
      ...overrides,
    };
  }

  /** Registers, submits and approves a fresh two-unit asset — each test that mutates unit/
   * application state gets its own asset so tests never contend over the same units. */
  async function freshApprovedAsset() {
    const asset = await registerAsset(treasurerCtx, {
      title: "AP Test Asset",
      category: "RESIDENTIAL_BUILDING",
      acquisitionCost: 8_000_000,
      sellingPrice: 10_000_000,
      totalUnits: 2,
      acquisitionDate: new Date("2026-01-01"),
      fundingSourceAccountId: bankAccountId,
    });
    await submitForApproval(treasurerCtx, asset.id);
    return approveAcquisition(adminCtx, asset.id);
  }

  beforeAll(async () => {
    await db.$transaction([
      db.assetAllocationOwner.deleteMany(),
      db.assetAllocation.deleteMany(),
      db.assetApplication.deleteMany(),
      db.assetUnit.deleteMany(),
      db.assetAcquisition.deleteMany(),
      db.auditLog.deleteMany(),
      db.loan.deleteMany({ where: { member: { email: { contains: "ap-test-" } } } }),
      db.member.deleteMany({ where: { email: { contains: "ap-test-" } } }),
      db.user.deleteMany({ where: { email: { contains: "ap-test-" } } }),
    ]);

    const admin = await createUser({ email: "ap-test-admin@test.local", password: "Password123!", name: "AP Test Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "ap-test-treasurer@test.local", password: "Password123!", name: "AP Test Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    await updateAssetPurchaseSettings(adminCtx, {
      minMembershipMonths: 6,
      minSavingsBalance: 100_000,
      blockIfLoanDefaulted: true,
      minDepositPercent: 10,
      maxInstalmentMonths: 60,
      defaultInterestRatePercent: 0,
      adminChargePercent: 0,
      latePenaltyRatePercent: 0,
      gracePeriodDays: 0,
      earlyRepaymentDiscountPercent: 0,
      cancellationChargePercent: 0,
    });

    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
  });

  afterAll(async () => {
    await db.assetAllocationOwner.deleteMany();
    await db.assetAllocation.deleteMany();
    await db.assetApplication.deleteMany();
    await db.assetUnit.deleteMany();
    await db.assetAcquisition.deleteMany();
    await db.$disconnect();
  });

  it("computes eligibility from tenure, savings balance and loan default status", async () => {
    const member = await createMember(adminCtx, memberInput());
    const eligible = await checkAssetPurchaseEligibility(member.id);
    expect(eligible.eligible).toBe(true);
    expect(eligible.meetsMembershipTenure).toBe(true);
    expect(eligible.meetsSavingsMinimum).toBe(true);
    expect(eligible.hasDefaultedLoan).toBe(false);
  });

  it("blocks an application from a member too new to the cooperative", async () => {
    const asset = await freshApprovedAsset();
    const newMember = await createMember(adminCtx, memberInput({ dateJoined: new Date().toISOString().slice(0, 10) }));
    await expect(createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: newMember.id })).rejects.toThrow(/not eligible/i);
  });

  it("blocks an application from a member with a loan in default", async () => {
    const asset = await freshApprovedAsset();
    const defaultedMember = await createMember(adminCtx, memberInput());
    await db.loan.create({
      data: {
        memberId: defaultedMember.id,
        loanAmount: 100_000,
        interestRate: 10,
        repaymentType: "FLAT",
        durationMonths: 6,
        startMonth: new Date("2026-01-01"),
        endMonth: new Date("2026-06-01"),
        totalInterest: 10_000,
        totalRepayment: 110_000,
        monthlyRepayment: 18_333,
        outstandingBalance: 110_000,
        status: "DEFAULTED",
      },
    });
    const eligibility = await checkAssetPurchaseEligibility(defaultedMember.id);
    expect(eligibility.hasDefaultedLoan).toBe(true);
    expect(eligibility.eligible).toBe(false);
    await expect(createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: defaultedMember.id })).rejects.toThrow(/default/i);
  });

  it("carries a member self-service application through approve → allocate, flipping the unit and application status", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const memberUser = await createUser({ email: `ap-test-user-${memberCounter}@test.local`, password: "Password123!", name: member.fullName, role: "MEMBER", memberId: member.id });
    const memberCtx: Ctx = { userId: memberUser.id, role: "MEMBER", name: memberUser.name, email: memberUser.email, memberId: member.id };

    const application = await requestAssetApplication(memberCtx, { assetId: asset.id, unitsRequested: 1 });
    expect(application.status).toBe("SUBMITTED");

    await approveApplication(adminCtx, application.id);
    const approvedApp = await getApplication(adminCtx, application.id);
    expect(approvedApp.status).toBe("APPROVED");

    const availableUnit = approvedApp.asset.units.find((u) => u.status === "AVAILABLE")!;
    const [allocation] = await allocateAsset(adminCtx, { applicationId: application.id, unitIds: [availableUnit.id] });
    expect(allocation.owners).toHaveLength(1);
    expect(Number(allocation.owners[0].sharePercent)).toBe(100);

    const unit = await db.assetUnit.findUniqueOrThrow({ where: { id: availableUnit.id } });
    expect(unit.status).toBe("ALLOCATED");
    const finalApp = await getApplication(adminCtx, application.id);
    expect(finalApp.status).toBe("ALLOCATED");
  });

  it("blocks approving your own staff-created application (separation of duties)", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const application = await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id });
    await expect(approveApplication(treasurerCtx, application.id)).rejects.toThrow(/own/i);
  });

  it("rejects with a reason and leaves no allocation", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const application = await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id });
    const rejected = await rejectApplication(adminCtx, application.id, "Insufficient documentation.");
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectionReason).toMatch(/documentation/i);
  });

  it("waitlists an application, then still allows allocation once a unit is selected", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const application = await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id });
    await waitlistApplication(adminCtx, application.id, "No units free right now.");
    const waitlisted = await getApplication(adminCtx, application.id);
    expect(waitlisted.status).toBe("WAITLISTED");

    const availableUnit = waitlisted.asset.units.find((u) => u.status === "AVAILABLE")!;
    const [allocation] = await allocateAsset(adminCtx, { applicationId: application.id, unitIds: [availableUnit.id] });
    expect(allocation.status).toBe("ACTIVE");
    const finalApp = await getApplication(adminCtx, application.id);
    expect(finalApp.status).toBe("ALLOCATED");
  });

  it("supports joint ownership, with shares that must sum to 100%", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const coMember = await createMember(adminCtx, memberInput());

    const application = await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id });
    await approveApplication(adminCtx, application.id);
    const approvedApp = await getApplication(adminCtx, application.id);
    const availableUnit = approvedApp.asset.units.find((u) => u.status === "AVAILABLE")!;

    await expect(
      allocateAsset(adminCtx, {
        applicationId: application.id,
        unitIds: [availableUnit.id],
        owners: [{ memberId: member.id, sharePercent: 60 }, { memberId: coMember.id, sharePercent: 30 }],
      }),
    ).rejects.toThrow(/100%/);

    const [allocation] = await allocateAsset(adminCtx, {
      applicationId: application.id,
      unitIds: [availableUnit.id],
      owners: [{ memberId: member.id, sharePercent: 60 }, { memberId: coMember.id, sharePercent: 40 }],
    });
    expect(allocation.owners).toHaveLength(2);
    expect(allocation.owners.find((o) => o.memberId === member.id)?.isPrimary).toBe(true);
    expect(allocation.owners.find((o) => o.memberId === coMember.id)?.isPrimary).toBe(false);
  });

  it("cancelling an allocation frees the unit and reopens the application for re-allocation", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const application = await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id });
    await approveApplication(adminCtx, application.id);
    const approvedApp = await getApplication(adminCtx, application.id);
    const availableUnit = approvedApp.asset.units.find((u) => u.status === "AVAILABLE")!;
    const [allocation] = await allocateAsset(adminCtx, { applicationId: application.id, unitIds: [availableUnit.id] });

    const cancelled = await cancelAllocation(adminCtx, allocation.id, "Member withdrew.");
    expect(cancelled.status).toBe("CANCELLED");

    const unit = await db.assetUnit.findUniqueOrThrow({ where: { id: allocation.unitId } });
    expect(unit.status).toBe("AVAILABLE");

    const reopenedApp = await getApplication(adminCtx, application.id);
    expect(reopenedApp.status).toBe("APPROVED");

    const refetched = await getAllocation(adminCtx, allocation.id);
    expect(refetched.cancellationReason).toMatch(/withdrew/i);
  });

  it("refuses an allocation when the unit count doesn't match units requested", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const application = await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id, unitsRequested: 2 });
    await approveApplication(adminCtx, application.id);
    const approvedApp = await getApplication(adminCtx, application.id);
    const oneUnit = approvedApp.asset.units.find((u) => u.status === "AVAILABLE")!;
    await expect(allocateAsset(adminCtx, { applicationId: application.id, unitIds: [oneUnit.id] })).rejects.toThrow(/requested 2 unit/i);
  });

  it("blocks a duplicate active application for the same member and asset", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    await createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id });
    await expect(createAssetApplication(treasurerCtx, { assetId: asset.id, memberId: member.id })).rejects.toThrow(/already has an active application/i);
  });

  it("is refused for a role without assetAcquisition.manage", async () => {
    const asset = await freshApprovedAsset();
    const member = await createMember(adminCtx, memberInput());
    const secretary = await createUser({ email: "ap-test-secretary@test.local", password: "Password123!", name: "AP Test Secretary", role: "SECRETARY" });
    const secretaryCtx: Ctx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    await expect(createAssetApplication(secretaryCtx, { assetId: asset.id, memberId: member.id })).rejects.toThrow(ForbiddenError);
  });
});
