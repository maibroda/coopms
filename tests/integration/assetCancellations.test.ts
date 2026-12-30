import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { round2 } from "@/lib/money";
import { createUser } from "@/lib/services/auth";
import { createMember, type MemberInput } from "@/lib/services/members";
import { registerAsset, submitForApproval, approveAcquisition } from "@/lib/services/assetAcquisitions";
import { createAssetApplication, approveApplication } from "@/lib/services/assetApplications";
import { allocateAsset } from "@/lib/services/assetAllocations";
import { generateInstalmentSchedule, recordAssetPayment } from "@/lib/services/assetPayments";
import { updateAssetPurchaseSettings, type AssetPurchaseSettingsValue } from "@/lib/services/settings";
import { getJournalEntry } from "@/lib/services/ledger";
import { proposeAssetCancellation, approveAssetCancellation, rejectAssetCancellation, listPendingAssetCancellations } from "@/lib/services/assetCancellations";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Asset cancellations — maker-checker void + refund/forfeit settlement", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let bankAccountId: string;
  let memberCounter = 0;

  const baseSettings: Omit<AssetPurchaseSettingsValue, "id"> = {
    minMembershipMonths: 0,
    minSavingsBalance: 0,
    blockIfLoanDefaulted: true,
    minDepositPercent: 10,
    maxInstalmentMonths: 60,
    defaultInterestRatePercent: 0,
    adminChargePercent: 2,
    latePenaltyRatePercent: 0,
    gracePeriodDays: 0,
    earlyRepaymentDiscountPercent: 0,
    cancellationChargePercent: 20,
  };
  async function setSettings(overrides: Partial<typeof baseSettings> = {}) {
    await updateAssetPurchaseSettings(adminCtx, { ...baseSettings, ...overrides });
  }

  function memberInput(overrides: Partial<MemberInput> = {}): MemberInput {
    memberCounter += 1;
    return {
      firstName: "AY",
      lastName: `Cancel Test Member ${memberCounter}`,
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 500_000,
      email: `ay-cancel-test-member-${memberCounter}@test.local`,
      ...overrides,
    };
  }

  async function freshAllocation() {
    const asset = await registerAsset(treasurerCtx, {
      title: "AY Cancel Test Asset",
      category: "RESIDENTIAL_BUILDING",
      acquisitionCost: 1_800_000,
      acquisitionExpenses: 200_000,
      sellingPrice: 3_000_000,
      totalUnits: 1,
      acquisitionDate: new Date("2026-01-01"),
      fundingSourceAccountId: bankAccountId,
    });
    await submitForApproval(treasurerCtx, asset.id);
    const approved = await approveAcquisition(adminCtx, asset.id);
    const member = await createMember(adminCtx, memberInput());
    const application = await createAssetApplication(treasurerCtx, { assetId: approved.id, memberId: member.id });
    await approveApplication(adminCtx, application.id);
    const full = await db.assetAcquisition.findUniqueOrThrow({ where: { id: approved.id }, include: { units: true } });
    const [allocation] = await allocateAsset(adminCtx, { applicationId: application.id, unitIds: [full.units[0].id] });
    return { allocation, member };
  }

  beforeAll(async () => {
    await db.$transaction([
      db.assetCancellation.deleteMany(),
      db.assetPayment.deleteMany(),
      db.assetInstalment.deleteMany(),
      db.assetAllocationOwner.deleteMany(),
      db.assetAllocation.deleteMany(),
      db.assetApplication.deleteMany(),
      db.assetUnit.deleteMany(),
      db.assetAcquisition.deleteMany(),
      db.auditLog.deleteMany(),
      db.member.deleteMany({ where: { email: { contains: "ay-cancel-test-" } } }),
      db.user.deleteMany({ where: { email: { contains: "ay-cancel-test-" } } }),
    ]);
    const admin = await createUser({ email: "ay-cancel-test-admin@test.local", password: "Password123!", name: "AY Cancel Test Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "ay-cancel-test-treasurer@test.local", password: "Password123!", name: "AY Cancel Test Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    await setSettings();
    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
  });

  afterAll(async () => {
    await db.assetCancellation.deleteMany();
    await db.assetPayment.deleteMany();
    await db.assetInstalment.deleteMany();
    await db.assetAllocationOwner.deleteMany();
    await db.assetAllocation.deleteMany();
    await db.assetApplication.deleteMany();
    await db.assetUnit.deleteMany();
    await db.assetAcquisition.deleteMany();
    await db.$disconnect();
  });

  it("refuses to propose without a generated schedule, and refuses a second pending proposal", async () => {
    const { allocation } = await freshAllocation();
    await expect(proposeAssetCancellation(treasurerCtx, allocation.id, "test")).rejects.toThrow(/no payment plan/i);

    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") });
    await proposeAssetCancellation(treasurerCtx, allocation.id, "Member relocated");
    await expect(proposeAssetCancellation(treasurerCtx, allocation.id, "again")).rejects.toThrow(/already pending/i);
  });

  it("enforces separation of duties — the proposer cannot approve or reject their own proposal", async () => {
    const { allocation } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") });
    const proposal = await proposeAssetCancellation(treasurerCtx, allocation.id, "Member defaulted");

    await expect(approveAssetCancellation(treasurerCtx, proposal.id, { refundAmount: 0, forfeitAmount: 0 })).rejects.toThrow(/own cancellation/i);
    await expect(rejectAssetCancellation(treasurerCtx, proposal.id, "nope")).rejects.toThrow(/own cancellation/i);
  });

  it("rejecting a proposal changes nothing — the allocation stays active with its schedule intact", async () => {
    const { allocation } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") });
    const proposal = await proposeAssetCancellation(treasurerCtx, allocation.id, "Having second thoughts");

    const rejected = await rejectAssetCancellation(adminCtx, proposal.id, "Member resolved the issue");
    expect(rejected.status).toBe("REJECTED");
    const stillActive = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    expect(stillActive.status).toBe("ACTIVE");
    expect(stillActive.numberOfInstalments).not.toBeNull();
  });

  it("approving with nothing yet collected voids the schedule entry and posts no fix-up entry, freeing the unit", async () => {
    const { allocation } = await freshAllocation();
    const schedule = await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") });
    const proposal = await proposeAssetCancellation(treasurerCtx, allocation.id, "Never paid a thing");

    const approved = await approveAssetCancellation(adminCtx, proposal.id, { refundAmount: 0, forfeitAmount: 0 });
    expect(approved.status).toBe("APPROVED");
    expect(approved.refundJournalEntryId).toBeNull();

    const voidedEntry = await db.journalEntry.findUniqueOrThrow({ where: { id: schedule.scheduleJournalEntryId! } });
    expect(voidedEntry.voidedAt).toBeTruthy();

    const final = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    expect(final.status).toBe("CANCELLED");
    const unit = await db.assetUnit.findUniqueOrThrow({ where: { id: allocation.unitId } });
    expect(unit.status).toBe("AVAILABLE");

    // Voiding fully unwinds the gain/interest/admin-charge recognition — scoped to this
    // allocation's own reference so it's immune to other tests posting concurrently, nothing
    // live should be left on the books since no cash was ever collected.
    const liveLines = await db.journalEntryLine.findMany({ where: { journalEntry: { reference: allocation.id, voidedAt: null } } });
    expect(liveLines).toHaveLength(0);
  });

  it("approving after partial collection balances the fix-up entry to the approver's own refund/forfeit split, not the proposal's default", async () => {
    const { allocation } = await freshAllocation();
    const schedule = await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      interestRate: 10,
      frequency: "MONTHLY",
      numberOfInstalments: 6,
      startDate: new Date("2027-01-01"),
    });
    await recordAssetPayment(adminCtx, allocation.id, { amount: 500_000, paidOn: "2027-01-01", channel: "CASH", destinationAccountId: bankAccountId });
    const midpoint = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    const netCollected = round2(Number(schedule.totalPayable) - Number(midpoint.outstandingBalance));
    expect(netCollected).toBeGreaterThan(0);

    const proposal = await proposeAssetCancellation(treasurerCtx, allocation.id, "Member can no longer afford it");
    expect(Number(proposal.proposedForfeitAmount)).toBe(round2(netCollected * 0.2)); // cancellationChargePercent = 20

    // Mismatched split must be refused.
    await expect(approveAssetCancellation(adminCtx, proposal.id, { refundAmount: 0, forfeitAmount: 0 })).rejects.toThrow(/add up to/i);

    // Approver overrides the proposed split entirely — their own numbers, not the proposal's.
    const refundAmount = round2(netCollected * 0.9);
    const forfeitAmount = round2(netCollected - refundAmount);
    const approved = await approveAssetCancellation(adminCtx, proposal.id, { refundAmount, forfeitAmount, refundAccountId: bankAccountId });
    expect(Number(approved.finalRefundAmount)).toBe(refundAmount);
    expect(Number(approved.finalForfeitAmount)).toBe(forfeitAmount);

    const fixupEntry = await getJournalEntry(adminCtx, approved.refundJournalEntryId!);
    const totalDebit = fixupEntry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = fixupEntry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(totalDebit).toBe(totalCredit);
    expect(totalDebit).toBe(netCollected);

    const unit = await db.assetUnit.findUniqueOrThrow({ where: { id: allocation.unitId } });
    expect(unit.status).toBe("AVAILABLE");
  });

  it("is refused for a role without approvals.manage, and lists pending proposals for review", async () => {
    const { allocation } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") });
    const proposal = await proposeAssetCancellation(treasurerCtx, allocation.id, "Testing permissions");

    const secretary = await createUser({ email: "ay-cancel-test-secretary@test.local", password: "Password123!", name: "AY Cancel Test Secretary", role: "SECRETARY" });
    const secretaryCtx: Ctx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    await expect(approveAssetCancellation(secretaryCtx, proposal.id, { refundAmount: 0, forfeitAmount: 0 })).rejects.toThrow(ForbiddenError);

    const pending = await listPendingAssetCancellations(adminCtx);
    expect(pending.some((p) => p.id === proposal.id)).toBe(true);
  });
});
