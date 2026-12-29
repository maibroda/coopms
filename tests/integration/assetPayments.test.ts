import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { round2 } from "@/lib/money";
import { createUser } from "@/lib/services/auth";
import { createMember, type MemberInput } from "@/lib/services/members";
import { registerAsset, submitForApproval, approveAcquisition } from "@/lib/services/assetAcquisitions";
import { createAssetApplication, approveApplication } from "@/lib/services/assetApplications";
import { allocateAsset } from "@/lib/services/assetAllocations";
import { generateInstalmentSchedule, recordAssetPayment, listMyAssetAllocations, getAssetArrears, restructureAssetAllocation } from "@/lib/services/assetPayments";
import { updateAssetPurchaseSettings, type AssetPurchaseSettingsValue } from "@/lib/services/settings";
import { getJournalEntry } from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Asset instalment payments — schedule generation and collection", () => {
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
    cancellationChargePercent: 0,
  };
  async function setSettings(overrides: Partial<typeof baseSettings> = {}) {
    await updateAssetPurchaseSettings(adminCtx, { ...baseSettings, ...overrides });
  }

  function memberInput(overrides: Partial<MemberInput> = {}): MemberInput {
    memberCounter += 1;
    return {
      firstName: "AY",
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
      email: `ay-test-member-${memberCounter}@test.local`,
      ...overrides,
    };
  }

  /** A fresh single-unit allocation (costBasis = 2,000,000, sellingPrice = 3,000,000, so a
   * 1,000,000 gain) for a fresh member — isolated per test so instalment state never bleeds
   * across tests. */
  async function freshAllocation() {
    const asset = await registerAsset(treasurerCtx, {
      title: "AY Test Asset",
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
      db.assetPayment.deleteMany(),
      db.assetInstalment.deleteMany(),
      db.assetAllocationOwner.deleteMany(),
      db.assetAllocation.deleteMany(),
      db.assetApplication.deleteMany(),
      db.assetUnit.deleteMany(),
      db.assetAcquisition.deleteMany(),
      db.auditLog.deleteMany(),
      db.member.deleteMany({ where: { email: { contains: "ay-test-" } } }),
      db.user.deleteMany({ where: { email: { contains: "ay-test-" } } }),
    ]);
    const admin = await createUser({ email: "ay-test-admin@test.local", password: "Password123!", name: "AY Test Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "ay-test-treasurer@test.local", password: "Password123!", name: "AY Test Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    await setSettings();
    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
  });

  afterAll(async () => {
    await db.assetPayment.deleteMany();
    await db.assetInstalment.deleteMany();
    await db.assetAllocationOwner.deleteMany();
    await db.assetAllocation.deleteMany();
    await db.assetApplication.deleteMany();
    await db.assetUnit.deleteMany();
    await db.assetAcquisition.deleteMany();
    await db.$disconnect();
  });

  it("generates a balanced schedule recognizing gain, interest and admin charge upfront, converting the unit into a receivable", async () => {
    const { allocation } = await freshAllocation();
    const updated = await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      interestRate: 12,
      frequency: "MONTHLY",
      numberOfInstalments: 6,
      startDate: new Date("2027-01-01"),
      repaymentType: "FLAT",
    });

    expect(Number(updated.costBasis)).toBe(2_000_000);
    expect(Number(updated.depositAmount)).toBe(300_000);
    expect(Number(updated.adminChargeAmount)).toBe(60_000); // 2% of 3,000,000
    expect(Number(updated.outstandingBalance)).toBe(Number(updated.totalPayable));
    expect(updated.instalments).toHaveLength(8); // admin charge + deposit + 6 instalments

    const entry = await getJournalEntry(adminCtx, updated.scheduleJournalEntryId!);
    const totalDebit = entry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = entry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(totalDebit).toBe(totalCredit);
    expect(totalDebit).toBe(Number(updated.totalPayable));

    const propertyLine = entry.lines.find((l) => Number(l.credit) === 2_000_000);
    expect(propertyLine).toBeTruthy();
    const gainLine = entry.lines.find((l) => Number(l.credit) === 1_000_000);
    expect(gainLine).toBeTruthy(); // 3,000,000 selling price - 2,000,000 cost basis
  });

  it("rejects a deposit below the policy minimum, and rejects generating a second schedule", async () => {
    const { allocation } = await freshAllocation();
    await expect(
      generateInstalmentSchedule(adminCtx, allocation.id, {
        depositAmount: 100_000, // policy minimum is 10% of 3,000,000 = 300,000
        frequency: "MONTHLY",
        numberOfInstalments: 6,
        startDate: new Date("2027-01-01"),
      }),
    ).rejects.toThrow(/deposit/i);

    await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      frequency: "MONTHLY",
      numberOfInstalments: 6,
      startDate: new Date("2027-01-01"),
    });
    await expect(
      generateInstalmentSchedule(adminCtx, allocation.id, {
        depositAmount: 300_000,
        frequency: "MONTHLY",
        numberOfInstalments: 6,
        startDate: new Date("2027-01-01"),
      }),
    ).rejects.toThrow(/already/i);
  });

  it("applies a partial payment against the earliest due row with the row's own principal/interest split", async () => {
    const { allocation } = await freshAllocation();
    const schedule = await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      frequency: "MONTHLY",
      numberOfInstalments: 6,
      startDate: new Date("2027-01-01"),
    });
    const adminChargeRow = schedule.instalments[0];
    expect(adminChargeRow.kind).toBe("ADMIN_CHARGE");
    expect(Number(adminChargeRow.amountDue)).toBe(60_000);

    const payment = await recordAssetPayment(adminCtx, allocation.id, {
      amount: 30_000,
      paidOn: "2027-01-01",
      channel: "BANK_TRANSFER",
      destinationAccountId: bankAccountId,
    });
    expect(Number(payment.amount)).toBe(30_000);
    expect(Number(payment.principal)).toBe(30_000); // the admin-charge row carries no interest
    expect(Number(payment.interest)).toBe(0);

    const row = await db.assetInstalment.findUniqueOrThrow({ where: { id: adminChargeRow.id } });
    expect(row.status).toBe("PARTIALLY_PAID");
    expect(Number(row.amountPaid)).toBe(30_000);

    const refreshed = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    expect(Number(refreshed.outstandingBalance)).toBe(Number(schedule.totalPayable) - 30_000);

    const entry = await getJournalEntry(adminCtx, payment.journalEntryId!);
    expect(entry.lines).toHaveLength(2);
    expect(entry.lines.reduce((s, l) => s + Number(l.debit), 0)).toBe(30_000);
  });

  it("walks a payment across several rows in due order and settles the plan to zero", async () => {
    const { allocation } = await freshAllocation();
    const schedule = await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      frequency: "MONTHLY",
      numberOfInstalments: 2,
      startDate: new Date("2027-01-01"),
    });
    const totalPayable = Number(schedule.totalPayable);

    // One payment covering admin charge + deposit + both instalments (slightly more than
    // needed, to confirm it gets capped rather than overpaid).
    await recordAssetPayment(adminCtx, allocation.id, {
      amount: totalPayable + 50_000,
      paidOn: "2027-01-01",
      channel: "CASH",
      destinationAccountId: bankAccountId,
    });

    const rows = await db.assetInstalment.findMany({ where: { allocationId: allocation.id } });
    expect(rows.every((r) => r.status === "PAID")).toBe(true);
    const final = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    expect(Number(final.outstandingBalance)).toBe(0);
    expect(final.status).toBe("COMPLETED");

    await expect(
      recordAssetPayment(adminCtx, allocation.id, { amount: 1, paidOn: "2027-02-01", channel: "CASH", destinationAccountId: bankAccountId }),
    ).rejects.toThrow(/active allocation/i);
  });

  it("charges a late penalty once against the next-due row when collected past the grace period", async () => {
    await setSettings({ latePenaltyRatePercent: 10, gracePeriodDays: 5 });
    const { allocation } = await freshAllocation();
    const pastStart = new Date();
    pastStart.setUTCDate(pastStart.getUTCDate() - 30);
    const schedule = await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      frequency: "MONTHLY",
      numberOfInstalments: 3,
      startDate: pastStart,
    });
    const adminChargeRow = schedule.instalments[0];

    const payment = await recordAssetPayment(adminCtx, allocation.id, {
      amount: 10_000,
      paidOn: new Date().toISOString().slice(0, 10),
      channel: "CASH",
      destinationAccountId: bankAccountId,
    });
    const row = await db.assetInstalment.findUniqueOrThrow({ where: { id: adminChargeRow.id } });
    expect(Number(row.penaltyAmount)).toBeGreaterThan(0);
    expect(Number(row.amountDue)).toBe(60_000 + Number(row.penaltyAmount));

    // A second payment on the same still-overdue row must not re-charge the penalty.
    await recordAssetPayment(adminCtx, allocation.id, {
      amount: 5_000,
      paidOn: new Date().toISOString().slice(0, 10),
      channel: "CASH",
      destinationAccountId: bankAccountId,
    });
    const rowAgain = await db.assetInstalment.findUniqueOrThrow({ where: { id: adminChargeRow.id } });
    expect(Number(rowAgain.penaltyAmount)).toBe(Number(row.penaltyAmount));
    void payment;
    await setSettings();
  });

  it("waives remaining interest on an explicit early full settlement, and posts the waiver as its own entry", async () => {
    await setSettings({ earlyRepaymentDiscountPercent: 10 });
    const { allocation } = await freshAllocation();
    const schedule = await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      interestRate: 12,
      frequency: "MONTHLY",
      numberOfInstalments: 6,
      startDate: new Date(),
    });
    const outstanding = Number(schedule.outstandingBalance);

    await expect(
      recordAssetPayment(adminCtx, allocation.id, { amount: 1, paidOn: new Date().toISOString().slice(0, 10), channel: "CASH", destinationAccountId: bankAccountId, settleInFull: true }),
    ).rejects.toThrow(/settling in full needs/i);

    const payment = await recordAssetPayment(adminCtx, allocation.id, {
      amount: outstanding,
      paidOn: new Date().toISOString().slice(0, 10),
      channel: "CASH",
      destinationAccountId: bankAccountId,
      settleInFull: true,
    });
    expect(Number(payment.discountApplied)).toBeGreaterThan(0);
    expect(Number(payment.amount)).toBeLessThan(outstanding);

    const rows = await db.assetInstalment.findMany({ where: { allocationId: allocation.id } });
    expect(rows.every((r) => r.status === "PAID")).toBe(true);
    const final = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    expect(Number(final.outstandingBalance)).toBe(0);

    const waiverEntry = await db.journalEntry.findFirst({ where: { reference: allocation.id, memo: { contains: "discount" } } });
    expect(waiverEntry).toBeTruthy();
    await setSettings();
  });

  it("is refused for a role without assetAcquisition.manage", async () => {
    const { allocation } = await freshAllocation();
    const secretary = await createUser({ email: "ay-test-secretary@test.local", password: "Password123!", name: "AY Test Secretary", role: "SECRETARY" });
    const secretaryCtx: Ctx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    await expect(
      generateInstalmentSchedule(secretaryCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("exposes a member's own allocation schedule to self.request without leaking other members'", async () => {
    const { allocation, member } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 6, startDate: new Date("2027-01-01") });

    const memberUser = await createUser({ email: `ay-test-user-${memberCounter}@test.local`, password: "Password123!", name: member.fullName, role: "MEMBER", memberId: member.id });
    const memberCtx: Ctx = { userId: memberUser.id, role: "MEMBER", name: memberUser.name, email: memberUser.email, memberId: member.id };

    const mine = await listMyAssetAllocations(memberCtx);
    expect(mine).toHaveLength(1);
    expect(mine[0].id).toBe(allocation.id);
    expect(mine[0].instalments.length).toBeGreaterThan(0);

    const { member: otherMember } = await freshAllocation();
    const otherUser = await createUser({ email: `ay-test-user-${memberCounter}-other@test.local`, password: "Password123!", name: otherMember.fullName, role: "MEMBER", memberId: otherMember.id });
    const otherCtx: Ctx = { userId: otherUser.id, role: "MEMBER", name: otherUser.name, email: otherUser.email, memberId: otherMember.id };
    expect(await listMyAssetAllocations(otherCtx)).toHaveLength(0); // that allocation never got a schedule generated
  });

  it("detects overdue instalments live, past the grace period, without flagging anything not yet due", async () => {
    await setSettings({ gracePeriodDays: 3 });
    const { allocation } = await freshAllocation();
    const pastStart = new Date();
    pastStart.setUTCDate(pastStart.getUTCDate() - 60);
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 3, startDate: pastStart });

    const arrears = await getAssetArrears(adminCtx);
    const row = arrears.find((r) => r.allocationId === allocation.id);
    expect(row).toBeTruthy();
    expect(row!.daysOverdue).toBeGreaterThan(0);
    expect(row!.overdueAmount).toBeGreaterThan(0);

    // A fresh, not-yet-due allocation must never show up.
    const { allocation: freshOne } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, freshOne.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 3, startDate: new Date() });
    const arrearsAfter = await getAssetArrears(adminCtx);
    expect(arrearsAfter.some((r) => r.allocationId === freshOne.id)).toBe(false);
    await setSettings();
  });

  it("restructures the remaining plan: supersedes unpaid rows, regenerates over the remaining principal, and adjusts interest on the ledger", async () => {
    const { allocation } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, allocation.id, {
      depositAmount: 300_000,
      interestRate: 10,
      frequency: "MONTHLY",
      numberOfInstalments: 6,
      startDate: new Date("2027-01-01"),
    });
    // Pay off the admin charge + deposit only, leaving all 6 instalments outstanding.
    await recordAssetPayment(adminCtx, allocation.id, { amount: 360_000, paidOn: "2027-01-01", channel: "CASH", destinationAccountId: bankAccountId });
    const beforeRestructure = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocation.id } });
    const outstandingBefore = Number(beforeRestructure.outstandingBalance);

    const restructured = await restructureAssetAllocation(adminCtx, allocation.id, {
      interestRate: 20,
      frequency: "MONTHLY",
      numberOfInstalments: 12,
      startDate: new Date("2027-02-01"),
      repaymentType: "FLAT",
    });

    const superseded = await db.assetInstalment.findMany({ where: { allocationId: allocation.id, status: "SUPERSEDED" } });
    expect(superseded).toHaveLength(6);
    const freshRows = await db.assetInstalment.findMany({ where: { allocationId: allocation.id, status: "PENDING" } });
    expect(freshRows).toHaveLength(12);

    // New outstanding balance must equal remaining principal + the new (higher-rate) interest —
    // strictly more than before, since the rate went up on the same remaining principal.
    expect(Number(restructured.outstandingBalance)).toBeGreaterThan(outstandingBefore);

    const adjustingEntry = await db.journalEntry.findFirst({ where: { reference: allocation.id, memo: { contains: "Restructuring" } } });
    expect(adjustingEntry).toBeTruthy();
    const full = await getJournalEntry(adminCtx, adjustingEntry!.id);
    const totalDebit = full.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = full.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(totalDebit).toBe(totalCredit);
    expect(totalDebit).toBe(round2(Number(restructured.outstandingBalance) - outstandingBefore));

    await expect(
      restructureAssetAllocation(adminCtx, allocation.id, { interestRate: 5, frequency: "MONTHLY", numberOfInstalments: 3, startDate: new Date() }),
    ).resolves.toBeTruthy(); // restructuring an already-restructured plan again must still work cleanly
  });
});
