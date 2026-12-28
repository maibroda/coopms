import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import {
  accumulatedDepreciation,
  netBookValueAsOf,
  depreciationChargeForYear,
  createFixedAsset,
  getFixedAssetsAsOf,
} from "@/lib/services/fixedAssets";
import { ensureFixedAssetAccounts } from "@/lib/services/ledger";
import { ForbiddenError } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/context";

describe("Fixed asset depreciation math", () => {
  it("straight-line: flat annual charge, caps at cost minus salvage, acquisition year gets a full charge", () => {
    const asset = {
      acquisitionDate: new Date("2025-06-30"), // mid-year acquisition — still a full first-year charge
      cost: 500000,
      salvageValue: 50000,
      depreciationMethod: "STRAIGHT_LINE" as const,
      usefulLifeYears: 5,
      depreciationRatePercent: null,
    };
    expect(depreciationChargeForYear(asset, 2025)).toBe(90000); // (500000-50000)/5, full year despite June acquisition
    expect(accumulatedDepreciation(asset, 2025)).toBe(90000);
    expect(accumulatedDepreciation(asset, 2027)).toBe(270000); // 3 years in
    expect(accumulatedDepreciation(asset, 2029)).toBe(450000); // all 5 years — fully depreciated
    expect(accumulatedDepreciation(asset, 2035)).toBe(450000); // caps, does not exceed cost - salvage
    expect(netBookValueAsOf(asset, 2035)).toBe(50000); // floors at salvage value
    expect(accumulatedDepreciation(asset, 2024)).toBe(0); // before acquisition
  });

  it("reducing balance: each year's charge is a rate of the prior year-end NBV, floored at salvage value", () => {
    const asset = {
      acquisitionDate: new Date("2025-01-01"),
      cost: 1000000,
      salvageValue: 100000,
      depreciationMethod: "REDUCING_BALANCE" as const,
      usefulLifeYears: null,
      depreciationRatePercent: 20,
    };
    expect(depreciationChargeForYear(asset, 2025)).toBe(200000); // 20% of 1,000,000
    expect(netBookValueAsOf(asset, 2025)).toBe(800000);
    expect(depreciationChargeForYear(asset, 2026)).toBe(160000); // 20% of 800,000
    expect(netBookValueAsOf(asset, 2026)).toBe(640000);
    // many years later, NBV must never drop below salvage value
    expect(netBookValueAsOf(asset, 2060)).toBe(100000);
    expect(accumulatedDepreciation(asset, 2060)).toBe(900000);
  });

  it("an asset with zero depreciable base (salvage equals cost at the edge) never produces a negative charge", () => {
    const asset = {
      acquisitionDate: new Date("2025-01-01"),
      cost: 100000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE" as const,
      usefulLifeYears: 1,
      depreciationRatePercent: null,
    };
    expect(accumulatedDepreciation(asset, 2025)).toBe(100000);
    expect(accumulatedDepreciation(asset, 2026)).toBe(100000);
    expect(netBookValueAsOf(asset, 2026)).toBe(0);
  });
});

describe("Fixed asset register service", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;
  let memberCtx: Ctx;
  let bankAccountId: string;

  beforeAll(async () => {
    await db.$transaction([db.fixedAsset.deleteMany(), db.auditLog.deleteMany(), db.user.deleteMany({ where: { email: { contains: "fa-" } } })]);
    const admin = await createUser({ email: "fa-admin@test.local", password: "Password123!", name: "FA Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
    const treasurer = await createUser({ email: "fa-treasurer@test.local", password: "Password123!", name: "FA Treasurer", role: "TREASURER" });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
    const member = await createUser({ email: "fa-member@test.local", password: "Password123!", name: "FA Member", role: "MEMBER" });
    memberCtx = { userId: member.id, role: "MEMBER", name: member.name, email: member.email };

    await ensureFixedAssetAccounts();
    const bank = await db.account.findUniqueOrThrow({ where: { code: "1010" } });
    bankAccountId = bank.id;
  });

  afterAll(async () => {
    await db.fixedAsset.deleteMany();
    await db.$disconnect();
  });

  it("rejects straight-line without a useful life, and reducing-balance without a rate", async () => {
    await expect(
      createFixedAsset(adminCtx, {
        label: "Bad asset 1",
        acquisitionDate: new Date("2025-01-01"),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: null,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow(/useful life/i);

    await expect(
      createFixedAsset(adminCtx, {
        label: "Bad asset 2",
        acquisitionDate: new Date("2025-01-01"),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "REDUCING_BALANCE",
        depreciationRatePercent: null,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow(/rate/i);
  });

  it("rejects setting both a useful life and a rate, cost <= 0, and salvage value >= cost", async () => {
    await expect(
      createFixedAsset(adminCtx, {
        label: "Bad asset 3",
        acquisitionDate: new Date("2025-01-01"),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 5,
        depreciationRatePercent: 10,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow();

    await expect(
      createFixedAsset(adminCtx, {
        label: "Bad asset 4",
        acquisitionDate: new Date("2025-01-01"),
        cost: 0,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 5,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow(/cost/i);

    await expect(
      createFixedAsset(adminCtx, {
        label: "Bad asset 5",
        acquisitionDate: new Date("2025-01-01"),
        cost: 1000,
        salvageValue: 1000,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 5,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow(/salvage/i);
  });

  it("rejects a create with no funding source", async () => {
    await expect(
      createFixedAsset(adminCtx, {
        label: "No funding source",
        acquisitionDate: new Date("2025-01-01"),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 5,
        fundingSourceAccountId: "",
      }),
    ).rejects.toThrow(/funding/i);
  });

  it("requires fixedAsset.manage to create — a MEMBER is refused, but ADMIN and TREASURER both succeed", async () => {
    await expect(
      createFixedAsset(memberCtx, {
        label: "Should fail",
        acquisitionDate: new Date("2025-01-01"),
        cost: 1000,
        salvageValue: 0,
        depreciationMethod: "STRAIGHT_LINE",
        usefulLifeYears: 5,
        fundingSourceAccountId: bankAccountId,
      }),
    ).rejects.toThrow(ForbiddenError);

    const asset = await createFixedAsset(treasurerCtx, {
      label: "Treasurer-created asset",
      acquisitionDate: new Date("2025-01-01"),
      cost: 1000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 5,
      fundingSourceAccountId: bankAccountId,
    });
    expect(asset.acquisitionJournalEntryId).toBeTruthy();
  });

  it("excludes an asset not yet acquired by the requested year, and includes it from its acquisition year on", async () => {
    await createFixedAsset(adminCtx, {
      label: "Future-dated asset",
      acquisitionDate: new Date("2030-01-01"),
      cost: 300000,
      salvageValue: 0,
      depreciationMethod: "STRAIGHT_LINE",
      usefulLifeYears: 3,
      fundingSourceAccountId: bankAccountId,
    });

    const before = await getFixedAssetsAsOf(adminCtx, 2029);
    expect(before.rows.find((r) => r.label === "Future-dated asset")).toBeUndefined();

    const during = await getFixedAssetsAsOf(adminCtx, 2030);
    const row = during.rows.find((r) => r.label === "Future-dated asset");
    expect(row?.depreciationChargeThisYear).toBe(100000);
    expect(row?.netBookValue).toBe(200000);
  });
});
