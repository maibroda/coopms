import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember, type MemberInput } from "@/lib/services/members";
import { registerAsset, submitForApproval, approveAcquisition, uploadAssetDocument } from "@/lib/services/assetAcquisitions";
import { createAssetApplication, approveApplication } from "@/lib/services/assetApplications";
import { allocateAsset, cancelAllocation } from "@/lib/services/assetAllocations";
import { generateInstalmentSchedule, recordAssetPayment } from "@/lib/services/assetPayments";
import { proposeAssetCancellation } from "@/lib/services/assetCancellations";
import { updateAssetPurchaseSettings, type AssetPurchaseSettingsValue } from "@/lib/services/settings";
import { getOwnershipRecord, startOwnershipDocumentation, transferOwnership, closeOwnershipRecord } from "@/lib/services/assetOwnership";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Asset ownership lifecycle — auto stages independent of an explicit, document-gated transfer", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let secretaryCtx: Ctx;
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
  async function setSettings(overrides: Partial<typeof baseSettings> = {}) {
    await updateAssetPurchaseSettings(adminCtx, { ...baseSettings, ...overrides });
  }

  function memberInput(overrides: Partial<MemberInput> = {}): MemberInput {
    memberCounter += 1;
    return {
      firstName: "AY",
      lastName: `Ownership Test Member ${memberCounter}`,
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 500_000,
      email: `ay-ownership-test-member-${memberCounter}@test.local`,
      ...overrides,
    };
  }

  async function freshAllocation(sellingPrice = 3_000_000) {
    const asset = await registerAsset(treasurerCtx, {
      title: "AY Ownership Test Asset",
      category: "RESIDENTIAL_BUILDING",
      acquisitionCost: 1_800_000,
      acquisitionExpenses: 200_000,
      sellingPrice,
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

  async function attachTransferDocument(ownershipRecordId: string) {
    await uploadAssetDocument(adminCtx, {
      entityType: "OWNERSHIP_RECORD",
      entityId: ownershipRecordId,
      documentType: "OWNERSHIP_TRANSFER",
      file: { fileName: "deed.pdf", mimeType: "application/pdf", data: Buffer.from("test") },
    });
  }

  beforeAll(async () => {
    await db.$transaction([
      db.assetOwnershipRecord.deleteMany(),
      db.assetDocument.deleteMany({ where: { entityType: "OWNERSHIP_RECORD" } }),
      db.assetCancellation.deleteMany(),
      db.assetPayment.deleteMany(),
      db.assetInstalment.deleteMany(),
      db.assetAllocationOwner.deleteMany(),
      db.assetAllocation.deleteMany(),
      db.assetApplication.deleteMany(),
      db.assetUnit.deleteMany(),
      db.assetAcquisition.deleteMany(),
      db.auditLog.deleteMany(),
      db.member.deleteMany({ where: { email: { contains: "ay-ownership-test-" } } }),
      db.user.deleteMany({ where: { email: { contains: "ay-ownership-test-" } } }),
    ]);
    const admin = await createUser({ email: "ay-ownership-test-admin@test.local", password: "Password123!", name: "AY Ownership Test Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "ay-ownership-test-treasurer@test.local", password: "Password123!", name: "AY Ownership Test Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    const secretary = await createUser({ email: "ay-ownership-test-secretary@test.local", password: "Password123!", name: "AY Ownership Test Secretary", role: "SECRETARY" });
    secretaryCtx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    await setSettings();
    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
  });

  afterAll(async () => {
    await db.assetOwnershipRecord.deleteMany();
    await db.assetDocument.deleteMany({ where: { entityType: "OWNERSHIP_RECORD" } });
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

  it("is created ALLOCATED the moment an allocation is made, and auto-advances through deposit/instalment/full payment", async () => {
    const { allocation } = await freshAllocation();
    const record = await getOwnershipRecord(adminCtx, allocation.id);
    expect(record.stage).toBe("ALLOCATED");

    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 3, startDate: new Date("2027-01-01") });
    expect((await getOwnershipRecord(adminCtx, allocation.id)).stage).toBe("ALLOCATED");

    await recordAssetPayment(adminCtx, allocation.id, { amount: 300_000, paidOn: "2027-01-01", channel: "CASH", destinationAccountId: bankAccountId });
    expect((await getOwnershipRecord(adminCtx, allocation.id)).stage).toBe("DEPOSIT_PAID");

    await recordAssetPayment(adminCtx, allocation.id, { amount: 500_000, paidOn: "2027-02-01", channel: "CASH", destinationAccountId: bankAccountId });
    expect((await getOwnershipRecord(adminCtx, allocation.id)).stage).toBe("INSTALMENT_IN_PROGRESS");

    await recordAssetPayment(adminCtx, allocation.id, { amount: 2_200_000, paidOn: "2027-03-01", channel: "CASH", destinationAccountId: bankAccountId, settleInFull: true });
    const final = await getOwnershipRecord(adminCtx, allocation.id);
    expect(final.stage).toBe("FULLY_PAID");
  });

  it("lazily backfills a record (and syncs its stage) for an allocation that predates Phase 5", async () => {
    const { allocation } = await freshAllocation();
    // Simulate a pre-Phase-5 row: no ownership record exists yet.
    await db.assetOwnershipRecord.deleteMany({ where: { allocationId: allocation.id } });
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 300_000, frequency: "MONTHLY", numberOfInstalments: 3, startDate: new Date("2027-01-01") });
    await recordAssetPayment(adminCtx, allocation.id, { amount: 300_000, paidOn: "2027-01-01", channel: "CASH", destinationAccountId: bankAccountId });

    const record = await getOwnershipRecord(adminCtx, allocation.id);
    expect(record.stage).toBe("DEPOSIT_PAID");
  });

  it("never transfers ownership on payment status alone — needs an explicit, document-gated, approvals.manage action", async () => {
    const { allocation } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, allocation.id, { depositAmount: 3_000_000, frequency: "MONTHLY", numberOfInstalments: 1, startDate: new Date("2027-01-01") });
    await recordAssetPayment(adminCtx, allocation.id, { amount: 3_000_000, paidOn: "2027-01-01", channel: "CASH", destinationAccountId: bankAccountId });
    const fullyPaid = await getOwnershipRecord(adminCtx, allocation.id);
    expect(fullyPaid.stage).toBe("FULLY_PAID");

    // Fully paid never by itself unlocks transfer.
    await expect(transferOwnership(adminCtx, allocation.id)).rejects.toThrow(/documentation has started/i);

    // Starting documentation needs assetAcquisition.manage.
    await expect(startOwnershipDocumentation(secretaryCtx, allocation.id)).rejects.toThrow(ForbiddenError);
    const pending = await startOwnershipDocumentation(adminCtx, allocation.id);
    expect(pending.stage).toBe("OWNERSHIP_PENDING_DOCUMENTATION");

    // Transfer needs approvals.manage, not just assetAcquisition.manage.
    await expect(transferOwnership(secretaryCtx, allocation.id)).rejects.toThrow(ForbiddenError);
    // And refuses without a required Ownership Transfer document attached.
    await expect(transferOwnership(adminCtx, allocation.id)).rejects.toThrow(/Attach at least one/i);

    await attachTransferDocument(pending.id);
    const transferred = await transferOwnership(adminCtx, allocation.id, "Deed handed over");
    expect(transferred.stage).toBe("OWNERSHIP_TRANSFERRED");
    expect(transferred.transferredById).toBe(adminCtx.userId);
    expect(transferred.transferNote).toBe("Deed handed over");

    // Closing needs the record to have actually transferred first.
    const other = await freshAllocation();
    await expect(closeOwnershipRecord(adminCtx, other.allocation.id)).rejects.toThrow(/already transferred/i);

    const closed = await closeOwnershipRecord(adminCtx, allocation.id, "Filed");
    expect(closed.stage).toBe("CLOSED");
    expect(closed.closedById).toBe(adminCtx.userId);
  });

  it("stays unreachable for cancellation once ownership has transferred (already blocked by the allocation's own COMPLETED status), and closes the record on an ordinary pre-schedule cancellation", async () => {
    const { allocation: transferredAllocation } = await freshAllocation();
    await generateInstalmentSchedule(adminCtx, transferredAllocation.id, { depositAmount: 3_000_000, frequency: "MONTHLY", numberOfInstalments: 1, startDate: new Date("2027-01-01") });
    await recordAssetPayment(adminCtx, transferredAllocation.id, { amount: 3_000_000, paidOn: "2027-01-01", channel: "CASH", destinationAccountId: bankAccountId });
    const pending = await startOwnershipDocumentation(adminCtx, transferredAllocation.id);
    await attachTransferDocument(pending.id);
    await transferOwnership(adminCtx, transferredAllocation.id);

    // Ownership only ever transfers after the allocation is COMPLETED, which the cancellation
    // flows already refuse on their own — a transferred allocation can never reach this far.
    await expect(proposeAssetCancellation(treasurerCtx, transferredAllocation.id, "Too late")).rejects.toThrow(/only an active allocation/i);

    const { allocation: plainAllocation } = await freshAllocation();
    await cancelAllocation(adminCtx, plainAllocation.id, "Member withdrew before any payment");
    const record = await getOwnershipRecord(adminCtx, plainAllocation.id);
    expect(record.stage).toBe("CLOSED");
  });
});
