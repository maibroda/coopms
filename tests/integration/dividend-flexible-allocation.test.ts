import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { createLoan, recordManualLoanRepayment } from "@/lib/services/loans";
import { declareOrRecomputeDraft, approveDeclaration, listExcludedMembers } from "@/lib/services/dividends";
import { listScenarios, createScenario, updateScenario, setScenarioActive } from "@/lib/services/dividendScenarios";
import type { Ctx } from "@/lib/auth/context";

// fileParallelism is disabled (vitest.config.ts) — test files run strictly one after another, so
// it's safe for this file to temporarily repoint the shared DividendAllocationScenario rows
// (SAVINGS/LOAN_REPAYMENT) away from their 60:40 default, as long as afterAll restores them
// exactly before the next file's beforeAll runs.
describe("Flexible dividend allocation — validation, Share Capital basis, and multi-basis combinations", () => {
  let adminCtx: Ctx;
  let memberAId: string;
  let memberBId: string;
  let memberCId: string; // deliberately zero savings/share-capital/repayments — excluded every way
  let savingsScenarioId: string;
  let repaymentScenarioId: string;
  let shareCapitalScenarioId: string;

  async function member(suffix: string, openingSavingsBalance: number) {
    return createMember(adminCtx, {
      firstName: "Flex",
      lastName: suffix,
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance,
    });
  }

  beforeAll(async () => {
    await db.$transaction([
      db.dividendClaim.deleteMany(),
      db.dividendScenarioAllocation.deleteMany(),
      db.dividendScenarioSnapshot.deleteMany(),
      db.dividendAllocation.deleteMany(),
      db.surplusDeclaration.deleteMany(),
      db.paymentClaim.deleteMany(),
      db.auditLog.deleteMany(),
      db.cooperativeSettings.deleteMany(),
      db.deductionScheduleRun.deleteMany(),
      db.loanRepayment.deleteMany(),
      db.productRepayment.deleteMany(),
      db.loan.deleteMany(),
      db.productSale.deleteMany(),
      db.contribution.deleteMany(),
      db.user.deleteMany(),
      db.member.deleteMany(),
    ]);

    const admin = await createUser({ email: "fdiv-admin@test.local", password: "Password123!", name: "Flex Dividend Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    // Savings: A=400,000 B=600,000 (total 1,000,000). Share capital set directly below (not part
    // of MemberInput — mirrors balances.ts's own bulk-import path, the only other writer of it).
    const memberA = await member("A", 400000);
    const memberB = await member("B", 600000);
    const memberC = await member("C", 0);
    memberAId = memberA.id;
    memberBId = memberB.id;
    memberCId = memberC.id;
    await db.member.update({ where: { id: memberAId }, data: { openingShareCapitalBalance: 100000 } });
    await db.member.update({ where: { id: memberBId }, data: { openingShareCapitalBalance: 300000 } });
    // Member C: zero savings, zero share capital, never took a loan — ineligible under every basis.

    // Loan repayments within 2090 (a year no other test file touches): A repays 100,000, B repays
    // 300,000 of a combined 400,000 — a clean 25:75 split, distinct from the 40:60 savings split.
    const loanA = await createLoan(adminCtx, { memberId: memberAId, loanAmount: 300000, interestRate: 10, durationMonths: 12, repaymentType: "FLAT", startMonth: "2090-01-01" });
    await recordManualLoanRepayment(adminCtx, loanA.id, { amount: 100000, paidOn: "2090-06-15" });
    const loanB = await createLoan(adminCtx, { memberId: memberBId, loanAmount: 900000, interestRate: 10, durationMonths: 12, repaymentType: "FLAT", startMonth: "2090-01-01" });
    await recordManualLoanRepayment(adminCtx, loanB.id, { amount: 300000, paidOn: "2090-06-15" });

    const scenarios = await listScenarios(adminCtx);
    savingsScenarioId = scenarios.find((s) => s.key === "SAVINGS")!.id;
    repaymentScenarioId = scenarios.find((s) => s.key === "LOAN_REPAYMENT")!.id;

    // TEST_FLEX_SHARE_CAPITAL is a permanent addition to the shared scenario table, same as the
    // seeded SAVINGS/LOAN_REPAYMENT rows — idempotent across repeated runs against the same
    // persistent test database, mirroring ensureDefaults()'s own "create once" convention.
    const existingFlex = scenarios.find((s) => s.key === "TEST_FLEX_SHARE_CAPITAL");
    shareCapitalScenarioId = existingFlex
      ? existingFlex.id
      : (
          await createScenario(adminCtx, {
            key: "TEST_FLEX_SHARE_CAPITAL",
            label: "Share capital",
            percentage: 0,
            calculationBasis: "SHARE_CAPITAL_TOTAL",
            inactiveMemberTreatment: "EXCLUDE",
            newJoinerTreatment: "PRORATE",
          })
        ).id;
    await updateScenario(adminCtx, shareCapitalScenarioId, {
      label: "Share capital",
      percentage: 0,
      calculationBasis: "SHARE_CAPITAL_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await setScenarioActive(adminCtx, shareCapitalScenarioId, false);
  });

  afterAll(async () => {
    // Restore the shared scenario table to its original 60:40 default — other test files
    // (dividends.test.ts, dividend-claims.test.ts, dividend-sweep.test.ts...) run after this one
    // and assume exactly that. TEST_FLEX_SHARE_CAPITAL can't be deleted once it's been used in a
    // snapshot, so it's left disabled instead, same as deleteScenario's own doc comment prescribes.
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 0.6,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await setScenarioActive(adminCtx, savingsScenarioId, true);
    await updateScenario(adminCtx, repaymentScenarioId, {
      label: "Loan repayments",
      percentage: 0.4,
      calculationBasis: "LOAN_REPAYMENT_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await setScenarioActive(adminCtx, repaymentScenarioId, true);
    await setScenarioActive(adminCtx, shareCapitalScenarioId, false);
    await db.$disconnect();
  });

  it("rejects a negative percentage and a percentage over 100% at the scenario level", async () => {
    await expect(
      createScenario(adminCtx, {
        key: "TEST_NEGATIVE",
        label: "Negative",
        percentage: -0.1,
        calculationBasis: "SAVINGS_TOTAL",
        inactiveMemberTreatment: "EXCLUDE",
        newJoinerTreatment: "PRORATE",
      }),
    ).rejects.toThrow(/between 0% and 100%/i);

    await expect(
      updateScenario(adminCtx, shareCapitalScenarioId, {
        label: "Share capital",
        percentage: 1.5,
        calculationBasis: "SHARE_CAPITAL_TOTAL",
        inactiveMemberTreatment: "EXCLUDE",
        newJoinerTreatment: "PRORATE",
      }),
    ).rejects.toThrow(/between 0% and 100%/i);
  });

  it("refuses to declare when active scenarios total 95% or 105%, but accepts exactly 100%", async () => {
    // 95%: Savings 55% + Loan repayments 40%, Share capital still disabled.
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 0.55,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await expect(declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1000000 })).rejects.toThrow(/100%.*95\.00%/s);

    // 105%: Savings 65% + Loan repayments 40%.
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 0.65,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await expect(declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1000000 })).rejects.toThrow(/100%.*105\.00%/s);

    // Exactly 100%: Savings 60% + Loan repayments 40% — back to the default combination.
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 0.6,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    const d = await declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1000000 });
    expect(d.status).toBe("DRAFT");
  });

  it("scenario A — a single basis (Savings 100%) distributes the whole pool by savings alone", async () => {
    await setScenarioActive(adminCtx, repaymentScenarioId, false);
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 1,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    const d = await declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1000000 });
    // dividendAmount defaults to 50% of declaredSurplus = 500,000, all via savings 40:60 (A:B).
    const allocA = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberAId } });
    const allocB = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberBId } });
    expect(Number(allocA.totalDividend)).toBe(200000); // 40% of 500,000
    expect(Number(allocB.totalDividend)).toBe(300000); // 60% of 500,000
    await setScenarioActive(adminCtx, repaymentScenarioId, true);
  });

  it("scenario C — Savings + Share Capital (no loan repayments) reconciles exactly", async () => {
    await setScenarioActive(adminCtx, repaymentScenarioId, false);
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 0.4,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await updateScenario(adminCtx, shareCapitalScenarioId, {
      label: "Share capital",
      percentage: 0.6,
      calculationBasis: "SHARE_CAPITAL_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await setScenarioActive(adminCtx, shareCapitalScenarioId, true);

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1000000 });
    const dividendAmount = Number(d.dividendAmount); // 500,000
    const allocA = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberAId } });
    const allocB = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberBId } });
    // Savings pool 40% of 500,000 = 200,000 split 40:60 (A:B) => A 80,000 / B 120,000.
    // Share capital pool 60% of 500,000 = 300,000 split 25:75 (100k/400k : 300k/400k) => A 75,000 / B 225,000.
    expect(Number(allocA.totalDividend)).toBe(80000 + 75000);
    expect(Number(allocB.totalDividend)).toBe(120000 + 225000);
    expect(Number(allocA.totalDividend) + Number(allocB.totalDividend)).toBe(dividendAmount); // reconciles exactly, no rounding leakage

    await setScenarioActive(adminCtx, shareCapitalScenarioId, false);
    await setScenarioActive(adminCtx, repaymentScenarioId, true);
  });

  it("scenario D — all three bases (Savings/Loan repayments/Share Capital) split proportionally and reconcile", async () => {
    await updateScenario(adminCtx, savingsScenarioId, {
      label: "Savings",
      percentage: 0.3,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await updateScenario(adminCtx, repaymentScenarioId, {
      label: "Loan repayments",
      percentage: 0.3,
      calculationBasis: "LOAN_REPAYMENT_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await updateScenario(adminCtx, shareCapitalScenarioId, {
      label: "Share capital",
      percentage: 0.4,
      calculationBasis: "SHARE_CAPITAL_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await setScenarioActive(adminCtx, shareCapitalScenarioId, true);

    const d = await declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1000000 });
    const snapshots = await db.dividendScenarioSnapshot.findMany({ where: { declarationId: d.id } });
    expect(snapshots).toHaveLength(3);
    const dividendAmount = Number(d.dividendAmount);

    const allocA = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberAId }, include: { scenarioAllocations: true } });
    const allocB = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberBId }, include: { scenarioAllocations: true } });
    const allocC = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberCId } });

    // Member C has zero savings, zero loan repayments and zero share capital — every scenario
    // finds them ineligible, so the declaration still creates a (zero-dividend) row for them with
    // a combined, human-readable exclusion reason covering all three scenarios.
    expect(Number(allocC.totalDividend)).toBe(0);
    expect(allocC.exclusionReason).toContain("Savings");
    expect(allocC.exclusionReason).toContain("Loan repayments");
    expect(allocC.exclusionReason).toContain("Share capital");
    expect(allocC.exclusionReason).toMatch(/zero eligible balance/i);

    const excluded = await listExcludedMembers(adminCtx, d.id);
    expect(excluded.map((e) => e.memberId)).toEqual([memberCId]);

    // Savings pool 150,000 split 40:60 => 60,000 / 90,000. Loan-repayment pool 150,000 split
    // 25:75 (100k/300k of 400k) => 37,500 / 112,500. Share-capital pool 200,000 split 25:75
    // (100k/300k of 400k) => 50,000 / 150,000. Totals: A 147,500, B 352,500.
    expect(Number(allocA.totalDividend)).toBe(60000 + 37500 + 50000);
    expect(Number(allocB.totalDividend)).toBe(90000 + 112500 + 150000);
    // The whole pool reconciles exactly across every member (A + B, since C contributes 0) — no
    // rounding leakage anywhere in the three-way split.
    expect(Number(allocA.totalDividend) + Number(allocB.totalDividend) + Number(allocC.totalDividend)).toBe(dividendAmount);
    expect(allocA.scenarioAllocations).toHaveLength(3);
    expect(allocB.scenarioAllocations).toHaveLength(3);
  });

  it("keeps an approved declaration's scenario snapshot unchanged even after the live scenario configuration is edited afterward", async () => {
    const d = await db.surplusDeclaration.findUniqueOrThrow({ where: { year: 2090 } });
    await approveDeclaration(adminCtx, d.id, { claimDeadline: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
    const snapshotBefore = await db.dividendScenarioSnapshot.findFirstOrThrow({ where: { declarationId: d.id, scenarioKey: "TEST_FLEX_SHARE_CAPITAL" } });
    expect(Number(snapshotBefore.percentage)).toBe(0.4);

    // Edit the live Share Capital scenario's percentage after approval — the 2090 declaration's
    // own snapshot, and thus every member's already-computed entitlement, must not change.
    await updateScenario(adminCtx, shareCapitalScenarioId, {
      label: "Share capital",
      percentage: 0.9,
      calculationBasis: "SHARE_CAPITAL_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });

    const snapshotAfter = await db.dividendScenarioSnapshot.findFirstOrThrow({ where: { declarationId: d.id, scenarioKey: "TEST_FLEX_SHARE_CAPITAL" } });
    expect(Number(snapshotAfter.percentage)).toBe(0.4); // unchanged — the 0.9 edit never touched this historical row
    expect(Number(snapshotAfter.poolAmount)).toBe(Number(snapshotBefore.poolAmount));

    const allocA = await db.dividendAllocation.findFirstOrThrow({ where: { declarationId: d.id, memberId: memberAId } });
    expect(Number(allocA.totalDividend)).toBeGreaterThan(0); // untouched by the later edit

    // Recompute is refused outright on an approved declaration — the edited percentage can never
    // even be applied to 2090's own numbers.
    await expect(declareOrRecomputeDraft(adminCtx, { year: 2090, declaredSurplus: 1200000 })).rejects.toThrow(/approved/i);

    // Restore the percentage this test perturbed, for the next test in this file.
    await updateScenario(adminCtx, shareCapitalScenarioId, {
      label: "Share capital",
      percentage: 0.4,
      calculationBasis: "SHARE_CAPITAL_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await setScenarioActive(adminCtx, shareCapitalScenarioId, false);
  });
});
