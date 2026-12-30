import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import {
  registerAsset,
  updateAsset,
  submitForApproval,
  approveAcquisition,
  rejectAcquisition,
  getAsset,
} from "@/lib/services/assetAcquisitions";
import { getJournalEntry, PROPERTY_HELD_FOR_SALE_CODE } from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Asset acquisitions — approval workflow and ledger integration", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let bankAccountId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.assetUnit.deleteMany(),
      db.assetAcquisition.deleteMany(),
      db.auditLog.deleteMany(),
      db.user.deleteMany({ where: { email: { contains: "aa-test-" } } }),
    ]);
    const admin = await createUser({ email: "aa-test-admin@test.local", password: "Password123!", name: "AA Test Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "aa-test-treasurer@test.local", password: "Password123!", name: "AA Test Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };

    bankAccountId = (await db.account.findUniqueOrThrow({ where: { code: "1010" } })).id;
  });

  afterAll(async () => {
    await db.assetUnit.deleteMany();
    await db.assetAcquisition.deleteMany();
    await db.$disconnect();
  });

  function baseInput(overrides: Partial<Parameters<typeof registerAsset>[1]> = {}) {
    return {
      title: "Three-bedroom bungalow, Plot 12",
      category: "RESIDENTIAL_BUILDING" as const,
      acquisitionCost: 8_000_000,
      acquisitionExpenses: 200_000,
      sellingPrice: 10_000_000,
      acquisitionDate: new Date("2026-01-01"),
      fundingSourceAccountId: bankAccountId,
      ...overrides,
    };
  }

  it("registers a draft with one unit per totalUnits, visible to no one until approved", async () => {
    const asset = await registerAsset(treasurerCtx, baseInput({ totalUnits: 3 }));
    expect(asset.status).toBe("DRAFT");
    const withUnits = await getAsset(treasurerCtx, asset.id);
    expect(withUnits.units).toHaveLength(3);
    expect(withUnits.units.every((u) => u.status === "AVAILABLE")).toBe(true);
  });

  it("carries a draft through submit → approve, posting a balanced journal entry", async () => {
    const asset = await registerAsset(treasurerCtx, baseInput());
    await submitForApproval(treasurerCtx, asset.id);

    const pendingState = await getAsset(treasurerCtx, asset.id);
    expect(pendingState.status).toBe("PENDING_APPROVAL");

    const approved = await approveAcquisition(adminCtx, asset.id);
    expect(approved.status).toBe("APPROVED");
    expect(approved.acquisitionJournalEntryId).toBeTruthy();

    const entry = await getJournalEntry(adminCtx, approved.acquisitionJournalEntryId!);
    expect(entry.lines).toHaveLength(2);
    const totalDebit = entry.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = entry.lines.reduce((s, l) => s + Number(l.credit), 0);
    expect(totalDebit).toBe(totalCredit);
    expect(totalDebit).toBe(8_200_000); // cost + expenses

    const propertyAccount = await db.account.findUniqueOrThrow({ where: { code: PROPERTY_HELD_FOR_SALE_CODE } });
    expect(Number(entry.lines.find((l) => l.accountId === propertyAccount.id)?.debit)).toBe(8_200_000);
    expect(Number(entry.lines.find((l) => l.accountId === bankAccountId)?.credit)).toBe(8_200_000);
  });

  it("blocks approving your own request (separation of duties)", async () => {
    const asset = await registerAsset(treasurerCtx, baseInput());
    await submitForApproval(treasurerCtx, asset.id);
    await expect(approveAcquisition(treasurerCtx, asset.id)).rejects.toThrow(/own/i);
  });

  it("rejects with a reason and never posts to the ledger", async () => {
    const asset = await registerAsset(treasurerCtx, baseInput());
    await submitForApproval(treasurerCtx, asset.id);
    const rejected = await rejectAcquisition(adminCtx, asset.id, "Price above market — renegotiate.");
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectionReason).toMatch(/renegotiate/i);
    expect(rejected.acquisitionJournalEntryId).toBeNull();
  });

  it("editing a rejected acquisition resets it to draft for resubmission", async () => {
    const asset = await registerAsset(treasurerCtx, baseInput());
    await submitForApproval(treasurerCtx, asset.id);
    await rejectAcquisition(adminCtx, asset.id, "Needs more detail.");
    const corrected = await updateAsset(treasurerCtx, asset.id, baseInput({ sellingPrice: 9_500_000 }));
    expect(corrected.status).toBe("DRAFT");
    expect(corrected.rejectionReason).toBeNull();
  });

  it("an approved acquisition can no longer be edited", async () => {
    const asset = await registerAsset(treasurerCtx, baseInput());
    await submitForApproval(treasurerCtx, asset.id);
    await approveAcquisition(adminCtx, asset.id);
    await expect(updateAsset(treasurerCtx, asset.id, baseInput())).rejects.toThrow(/already been approved/i);
  });

  it("is refused for a role without assetAcquisition.manage", async () => {
    const secretary = await createUser({ email: "aa-test-secretary@test.local", password: "Password123!", name: "AA Test Secretary", role: "SECRETARY" });
    const secretaryCtx: Ctx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    await expect(registerAsset(secretaryCtx, baseInput())).rejects.toThrow(ForbiddenError);
  });
});
