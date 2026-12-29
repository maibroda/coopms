import { db } from "@/lib/db";
import { num, round2, sum } from "@/lib/money";
import { addMonths, monthStart } from "@/lib/dates";
import { logAudit } from "./auditLog";
import { getSettings } from "./settings";
import { listScenarios } from "./dividendScenarios";
import { notifyMember } from "./notifications";
import { paginate } from "@/lib/pagination";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import { claimReference } from "./dividendClaims";
import type { DividendAllocationScenario, DividendCalculationBasis } from "@prisma/client";

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "dividend.view")) throw new ForbiddenError("dividend.view");
}

function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "dividend.manage")) throw new ForbiddenError("dividend.manage");
}

/**
 * Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection
 * (lib/db.ts) — applied here to the outer lookups and each transaction's main record only. The
 * bulk createMany() calls inside declareOrRecomputeDraft's and approveDeclaration's transactions
 * (scenario snapshots/allocations, dividend claims) aren't hand-edited row by row: they still run
 * through the extended client, so the extension scopes every row automatically, and hand-editing
 * loop-generated bulk-create arrays here would add a lot of surface on a calculation-heavy file
 * for marginal benefit — same boundary schedule.ts's postSchedule() draws.
 */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

interface MemberBasisInput {
  status: "ACTIVE" | "INACTIVE";
  dateJoined: Date;
  openingSavingsBalance: number;
  openingShareCapitalBalance: number;
  savingsHistory: { month: Date; amount: number }[]; // all contributions with month <= yearEnd
  shareCapitalHistory: { month: Date; amount: number }[]; // same, for share capital
  loanRepayments: { principal: number; interest: number; amount: number }[]; // within this year only
}

/**
 * Computes one member's eligible basis for one scenario. SAVINGS_TOTAL/SAVINGS_CLOSING are
 * identical in this system — coopms tracks savings as a running cumulative balance, not period
 * transactions, so "total eligible" and "closing balance" are the same figure (and intentionally
 * match the pre-existing fixed-formula computation exactly, so the pre-seeded 60/40 scenarios
 * reproduce historical behavior byte-for-byte). SHARE_CAPITAL_* mirrors SAVINGS_* against the
 * share-capital ledger instead. AVERAGE bases average the 12 (or fewer, for a mid-year joiner —
 * unless newJoinerTreatment is FULL) end-of-month balances across the year.
 */
function computeEligibleBasis(
  basis: DividendCalculationBasis,
  m: MemberBasisInput,
  yearStart: Date,
  yearEnd: Date,
  treatJoinAsFullYear: boolean,
): number {
  if (basis === "LOAN_REPAYMENT_PRINCIPAL") return round2(sum(m.loanRepayments.map((r) => r.principal)));
  if (basis === "LOAN_REPAYMENT_INTEREST") return round2(sum(m.loanRepayments.map((r) => r.interest)));
  if (basis === "LOAN_REPAYMENT_TOTAL") return round2(sum(m.loanRepayments.map((r) => r.amount)));

  const isShareCapital = basis.startsWith("SHARE_CAPITAL");
  const opening = isShareCapital ? m.openingShareCapitalBalance : m.openingSavingsBalance;
  const history = isShareCapital ? m.shareCapitalHistory : m.savingsHistory;
  const closing = round2(opening + sum(history.map((c) => c.amount)));

  if (basis === "SAVINGS_TOTAL" || basis === "SAVINGS_CLOSING" || basis === "SHARE_CAPITAL_TOTAL" || basis === "SHARE_CAPITAL_CLOSING") {
    return closing;
  }

  const effectiveStart =
    !treatJoinAsFullYear && m.dateJoined > yearStart ? monthStart(m.dateJoined.getUTCFullYear(), m.dateJoined.getUTCMonth() + 1) : yearStart;

  if (basis === "SAVINGS_MONTHLY_AVG" || basis === "SHARE_CAPITAL_MONTHLY_AVG") {
    const duringPeriod = history.filter((c) => c.month >= effectiveStart && c.month <= yearEnd);
    let months = 0;
    for (let cursor = effectiveStart; cursor <= yearEnd; cursor = addMonths(cursor, 1)) months++;
    return months > 0 ? round2(sum(duringPeriod.map((c) => c.amount)) / months) : 0;
  }

  // SAVINGS_AVERAGE / SHARE_CAPITAL_AVERAGE — average of end-of-month cumulative balances.
  const byMonth = new Map(history.map((c) => [c.month.getTime(), c.amount]));
  let running = opening + sum(history.filter((c) => c.month.getTime() < effectiveStart.getTime()).map((c) => c.amount));
  const monthlyBalances: number[] = [];
  for (let cursor = effectiveStart; cursor <= yearEnd; cursor = addMonths(cursor, 1)) {
    running += byMonth.get(cursor.getTime()) ?? 0;
    monthlyBalances.push(running);
  }
  return monthlyBalances.length ? round2(sum(monthlyBalances) / monthlyBalances.length) : 0;
}

function scenarioAppliesToMember(scenario: DividendAllocationScenario, m: MemberBasisInput, yearStart: Date, yearEnd: Date): boolean {
  if (m.status === "INACTIVE" && scenario.inactiveMemberTreatment === "EXCLUDE") return false;
  const joinedThisYear = m.dateJoined >= yearStart && m.dateJoined <= yearEnd;
  if (joinedThisYear && scenario.newJoinerTreatment === "EXCLUDE") return false;
  return true;
}

/**
 * `declaredSurplus` is still a plain number the Admin types in here, not computed by this
 * function — but it no longer has to come from outside the app. `getProfitOrLoss` in
 * financials.ts computes a year's Surplus or Deficit (Trading Account + loan/land interest −
 * expenses − audit fee) from the year-end close plus coopms's own savings/loan data, and the
 * P&L page links here with that figure ready to paste in. The 5-way surplus appropriation
 * (reserve/education/dividend/honorarium/meeting) is unchanged from the original fixed-formula
 * design. Only the dividend pool's split among members now comes from the active
 * DividendAllocationScenario rows (see dividendScenarios.ts) instead of a hardcoded 60/40 split —
 * one DividendScenarioSnapshot + per-member DividendScenarioAllocation row per active scenario.
 */
export async function declareOrRecomputeDraft(ctx: Ctx, input: { year: number; declaredSurplus: number }) {
  requireManage(ctx);
  if (!Number.isInteger(input.year) || input.year < 2000 || input.year > 2100) {
    throw new Error("Enter a valid financial year.");
  }
  if (!(input.declaredSurplus > 0)) {
    throw new Error("Declared surplus must be greater than zero.");
  }

  const existing = await db.surplusDeclaration.findUnique({ where: { year: input.year, ...orgScope(ctx) } });
  if (existing && existing.status === "APPROVED") {
    throw new Error(`${input.year}'s dividend declaration is already approved and locked. Approved declarations cannot be recomputed.`);
  }

  const scenarios = (await listScenarios(ctx)).filter((s) => s.isActive);
  if (scenarios.length === 0) throw new Error("No active dividend allocation scenarios are configured.");
  const percentageSum = round2(scenarios.reduce((a, s) => a + num(s.percentage), 0) * 100);
  if (Math.abs(percentageSum - 100) > 0.05) {
    throw new Error(`Active dividend allocation scenarios must sum to 100% (currently ${percentageSum.toFixed(2)}%).`);
  }

  const settings = await getSettings();
  const declaredSurplus = round2(input.declaredSurplus);

  const reserveFundAmount = round2(declaredSurplus * settings.reserveFundRate);
  const educationFundAmount = round2(declaredSurplus * settings.educationFundRate);
  const dividendAmount = round2(declaredSurplus * settings.dividendRate);
  const honorariumAmount = round2(declaredSurplus * settings.honorariumRate);
  const meetingExpensesAmount = round2(declaredSurplus * settings.meetingExpensesRate);

  const yearStart = new Date(Date.UTC(input.year, 0, 1));
  const yearEnd = new Date(Date.UTC(input.year, 11, 31));

  const [members, repaymentRows] = await Promise.all([
    db.member.findMany({
      where: orgScope(ctx),
      select: {
        id: true,
        status: true,
        dateJoined: true,
        openingSavingsBalance: true,
        openingShareCapitalBalance: true,
        contributions: { where: { month: { lte: yearEnd } }, select: { month: true, amount: true } },
        shareCapitalContributions: { where: { month: { lte: yearEnd } }, select: { month: true, amount: true } },
      },
    }),
    db.loanRepayment.findMany({
      where: { month: { gte: yearStart, lte: yearEnd }, ...orgScope(ctx) },
      select: { principal: true, interest: true, amount: true, loan: { select: { memberId: true } } },
    }),
  ]);

  const repaymentsByMember = new Map<string, { principal: number; interest: number; amount: number }[]>();
  for (const r of repaymentRows) {
    const memberId = r.loan.memberId;
    const list = repaymentsByMember.get(memberId) ?? [];
    list.push({ principal: num(r.principal), interest: num(r.interest), amount: num(r.amount) });
    repaymentsByMember.set(memberId, list);
  }

  const memberBasisInputs = new Map<string, MemberBasisInput>();
  for (const m of members) {
    memberBasisInputs.set(m.id, {
      status: m.status,
      dateJoined: m.dateJoined,
      openingSavingsBalance: num(m.openingSavingsBalance),
      openingShareCapitalBalance: num(m.openingShareCapitalBalance),
      savingsHistory: m.contributions.map((c) => ({ month: c.month, amount: num(c.amount) })),
      shareCapitalHistory: m.shareCapitalContributions.map((c) => ({ month: c.month, amount: num(c.amount) })),
      loanRepayments: repaymentsByMember.get(m.id) ?? [],
    });
  }

  // Per scenario: compute every member's eligible basis, apply inactive/new-joiner/min-balance
  // rules, then split the scenario's pool proportionally among those who qualify. Members who end
  // up with eligible === 0 under a scenario also get a human-readable reason for that scenario,
  // used below to explain a member whose total dividend comes out to zero across every scenario.
  const scenarioResults = scenarios.map((scenario) => {
    const perMember = members.map((m) => {
      const basisInput = memberBasisInputs.get(m.id)!;
      const applies = scenarioAppliesToMember(scenario, basisInput, yearStart, yearEnd);
      let eligible = applies
        ? computeEligibleBasis(scenario.calculationBasis, basisInput, yearStart, yearEnd, scenario.newJoinerTreatment === "FULL")
        : 0;
      const minBalance = scenario.minQualifyingBalance != null ? num(scenario.minQualifyingBalance) : null;
      let reason: string | null = null;
      if (!applies && basisInput.status === "INACTIVE") reason = `${scenario.label}: excluded — inactive member`;
      else if (!applies) reason = `${scenario.label}: excluded — joined this year`;
      else if (minBalance != null && eligible < minBalance) reason = `${scenario.label}: below the ₦${minBalance.toLocaleString()} minimum qualifying balance`;
      else if (eligible === 0) reason = `${scenario.label}: zero eligible balance`;
      if (minBalance != null && eligible < minBalance) eligible = 0;
      return { memberId: m.id, eligible: round2(eligible), reason: eligible === 0 ? reason : null };
    });
    const totalEligibleBasis = round2(sum(perMember.map((p) => p.eligible)));
    const poolAmount = round2(dividendAmount * num(scenario.percentage));
    const allocations = perMember.map((p) => ({
      memberId: p.memberId,
      eligible: p.eligible,
      reason: p.reason,
      amount: totalEligibleBasis > 0 ? round2((poolAmount * p.eligible) / totalEligibleBasis) : 0,
    }));
    const allocatedSum = round2(sum(allocations.map((a) => a.amount)));
    return {
      scenario,
      totalEligibleBasis,
      poolAmount,
      unallocatedPool: round2(poolAmount - allocatedSum),
      allocations,
    };
  });

  const totalDividendByMember = new Map<string, number>();
  const exclusionReasonsByMember = new Map<string, string[]>();
  for (const r of scenarioResults) {
    for (const a of r.allocations) {
      totalDividendByMember.set(a.memberId, round2((totalDividendByMember.get(a.memberId) ?? 0) + a.amount));
      if (a.reason) exclusionReasonsByMember.set(a.memberId, [...(exclusionReasonsByMember.get(a.memberId) ?? []), a.reason]);
    }
  }

  const declaration = await db.$transaction(async (tx) => {
    if (existing) {
      await tx.dividendAllocation.deleteMany({ where: { declarationId: existing.id } });
      await tx.dividendScenarioSnapshot.deleteMany({ where: { declarationId: existing.id } });
      await tx.surplusDeclaration.delete({ where: { id: existing.id } });
    }
    const created = await tx.surplusDeclaration.create({
      data: {
        year: input.year,
        declaredSurplus,
        ...orgScope(ctx),
        reserveFundRate: settings.reserveFundRate,
        educationFundRate: settings.educationFundRate,
        dividendRate: settings.dividendRate,
        honorariumRate: settings.honorariumRate,
        meetingExpensesRate: settings.meetingExpensesRate,
        reserveFundAmount,
        educationFundAmount,
        dividendAmount,
        honorariumAmount,
        meetingExpensesAmount,
        distributionMethod: settings.dividendDistributionMethod,
        declaredById: ctx.userId,
        allocations: {
          create: members.map((m) => {
            const totalDividend = totalDividendByMember.get(m.id) ?? 0;
            return {
              memberId: m.id,
              totalDividend,
              exclusionReason: totalDividend === 0 ? (exclusionReasonsByMember.get(m.id) ?? []).join("; ") || null : null,
            };
          }),
        },
      },
      include: { allocations: true },
    });

    await tx.dividendScenarioSnapshot.createMany({
      data: scenarioResults.map((r) => ({
        declarationId: created.id,
        scenarioKey: r.scenario.key,
        label: r.scenario.label,
        calculationBasis: r.scenario.calculationBasis,
        percentage: r.scenario.percentage,
        poolAmount: r.poolAmount,
        totalEligibleBasis: r.totalEligibleBasis,
        unallocatedPool: r.unallocatedPool,
      })),
    });

    const allocationIdByMember = new Map(created.allocations.map((a) => [a.memberId, a.id]));
    const scenarioAllocationRows = scenarioResults.flatMap((r) =>
      r.allocations
        .filter((a) => a.amount > 0 && allocationIdByMember.has(a.memberId))
        .map((a) => ({
          allocationId: allocationIdByMember.get(a.memberId)!,
          scenarioKey: r.scenario.key,
          label: r.scenario.label,
          eligibleBasisValue: a.eligible,
          allocatedAmount: a.amount,
        })),
    );
    if (scenarioAllocationRows.length > 0) {
      await tx.dividendScenarioAllocation.createMany({ data: scenarioAllocationRows });
    }

    return created;
  });

  await logAudit(ctx, {
    action: existing ? "DIVIDEND_DECLARATION_RECOMPUTED" : "DIVIDEND_DECLARATION_CREATED",
    entityType: "SurplusDeclaration",
    entityId: declaration.id,
    after: {
      year: declaration.year,
      declaredSurplus,
      dividendAmount,
      scenarios: scenarioResults.map((r) => ({ key: r.scenario.key, poolAmount: r.poolAmount, totalEligibleBasis: r.totalEligibleBasis })),
      memberCount: declaration.allocations.length,
    },
  });

  return declaration;
}

/**
 * input.claimDeadline is required for CLAIM_BASED declarations (the original workflow, unchanged)
 * and ignored for AUTOMATIC_BANK ones — those have no claim step or deadline at all. Branches by
 * declaration.distributionMethod (snapshotted at draft time — see declareOrRecomputeDraft above),
 * never by the org's current settings default, so changing that default never alters an
 * already-drafted declaration's approval behavior.
 */
export async function approveDeclaration(
  ctx: Ctx,
  id: string,
  input: { claimDeadline?: Date; reminderStage1Days?: number | null; reminderStage2Days?: number | null; reminderStage3Days?: number | null },
) {
  requireManage(ctx);
  const declaration = await db.surplusDeclaration.findUniqueOrThrow({ where: { id, ...orgScope(ctx) }, include: { allocations: true } });
  if (declaration.status === "APPROVED") throw new Error("This declaration is already approved.");

  const qualifying = declaration.allocations.filter((a) => num(a.totalDividend) > 0);
  const isAutomatic = declaration.distributionMethod === "AUTOMATIC_BANK";
  if (!isAutomatic && !(input.claimDeadline && input.claimDeadline > new Date())) {
    throw new Error("Claim deadline must be in the future.");
  }

  const { updated, qualifyingMemberIds } = await db.$transaction(async (tx) => {
    const updated = await tx.surplusDeclaration.update({
      where: { id, ...orgScope(ctx) },
      data: {
        status: "APPROVED",
        approvedById: ctx.userId,
        approvedAt: new Date(),
        claimDeadline: isAutomatic ? null : input.claimDeadline,
        reminderStage1Days: isAutomatic ? null : (input.reminderStage1Days ?? null),
        reminderStage2Days: isAutomatic ? null : (input.reminderStage2Days ?? null),
        reminderStage3Days: isAutomatic ? null : (input.reminderStage3Days ?? null),
      },
    });

    const members = await tx.member.findMany({
      where: { id: { in: qualifying.map((a) => a.memberId) }, ...orgScope(ctx) },
      select: { id: true, bankName: true, bankAccountNumber: true, bankAccountName: true },
    });
    const memberById = new Map(members.map((m) => [m.id, m]));

    if (isAutomatic) {
      // No member claim action exists for this method — every qualifying member's claim is
      // created directly, already past the "member claimed it" step (PENDING_VERIFICATION, the
      // same status claimDividend() sets for a self-service BANK claim today), reusing the exact
      // same verify -> approve -> process -> paid pipeline. A member with no complete bank
      // details on file is excluded from that pipeline (MISSING_BANK_DETAILS) until
      // recheckBankDetails() clears it.
      await tx.dividendClaim.createMany({
        data: qualifying.map((a) => {
          const member = memberById.get(a.memberId);
          const hasBankDetails = !!(member?.bankName && member?.bankAccountNumber && member?.bankAccountName);
          return {
            declarationId: id,
            memberId: a.memberId,
            claimDeadline: null,
            status: hasBankDetails ? ("PENDING_VERIFICATION" as const) : ("MISSING_BANK_DETAILS" as const),
            paymentMethod: "BANK" as const,
            bankName: member?.bankName ?? null,
            bankAccountNumber: member?.bankAccountNumber ?? null,
            bankAccountName: member?.bankAccountName ?? null,
            claimReference: claimReference(declaration.year, a.memberId),
            claimedAt: new Date(),
          };
        }),
        skipDuplicates: true,
      });
    } else {
      await tx.dividendClaim.createMany({
        data: qualifying.map((a) => {
          const member = memberById.get(a.memberId);
          return {
            declarationId: id,
            memberId: a.memberId,
            claimDeadline: input.claimDeadline,
            bankName: member?.bankName ?? null,
            bankAccountNumber: member?.bankAccountNumber ?? null,
            bankAccountName: member?.bankAccountName ?? null,
          };
        }),
        skipDuplicates: true,
      });
    }

    return { updated, qualifyingMemberIds: members.map((m) => m.id) };
  });

  await logAudit(ctx, {
    action: "DIVIDEND_DECLARATION_APPROVED",
    entityType: "SurplusDeclaration",
    entityId: id,
    before: { status: declaration.status },
    after: {
      status: "APPROVED",
      year: declaration.year,
      declaredSurplus: num(declaration.declaredSurplus),
      distributionMethod: declaration.distributionMethod,
      claimDeadline: isAutomatic ? null : input.claimDeadline,
    },
  });

  for (const memberId of qualifyingMemberIds) {
    await notifyMember(memberId, {
      category: "DIVIDEND_DECLARED",
      title: `${declaration.year} dividend declared`,
      body: isAutomatic
        ? `Your ${declaration.year} dividend has been declared and scheduled for payment to your registered bank account.`
        : `Your ${declaration.year} dividend has been declared. Claim it in My Dividends before ${input.claimDeadline!.toDateString()}.`,
      linkHref: "/me/dividends",
    });
  }

  return updated;
}

/** Only a DRAFT declaration can be abandoned outright — an APPROVED one is a locked record. */
export async function deleteDraftDeclaration(ctx: Ctx, id: string) {
  requireManage(ctx);
  const declaration = await db.surplusDeclaration.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  if (declaration.status === "APPROVED") throw new Error("Approved declarations cannot be deleted.");
  await db.surplusDeclaration.delete({ where: { id, ...orgScope(ctx) } });
  await logAudit(ctx, {
    action: "DIVIDEND_DECLARATION_DELETED",
    entityType: "SurplusDeclaration",
    entityId: id,
    before: { year: declaration.year, declaredSurplus: num(declaration.declaredSurplus) },
  });
}

export async function listDeclarations(ctx: Ctx) {
  requireView(ctx);
  return db.surplusDeclaration.findMany({
    where: orgScope(ctx),
    orderBy: { year: "desc" },
    include: { _count: { select: { allocations: true } } },
  });
}

export async function getDeclaration(ctx: Ctx, id: string) {
  requireView(ctx);
  return db.surplusDeclaration.findUniqueOrThrow({ where: { id, ...orgScope(ctx) }, include: { scenarioSnapshots: true } });
}

/** A member's own approved dividend history — DRAFT declarations are internal working figures
 * and never shown to the member they belong to. */
export async function getMyDividendHistory(ctx: Ctx) {
  if (!can(ctx.role, "self.view")) throw new ForbiddenError("self.view");
  if (!ctx.memberId) return [];
  return db.dividendAllocation.findMany({
    where: { memberId: ctx.memberId, declaration: { status: "APPROVED" }, totalDividend: { gt: 0 }, ...orgScope(ctx) },
    include: { declaration: { select: { year: true, approvedAt: true } } },
    orderBy: { declaration: { year: "desc" } },
  });
}

export async function listAllocations(ctx: Ctx, declarationId: string, opts: { page: number; pageSize: number }) {
  requireView(ctx);
  const where = { declarationId, totalDividend: { gt: 0 }, ...orgScope(ctx) };
  const [items, total] = await Promise.all([
    db.dividendAllocation.findMany({
      where,
      include: {
        member: { select: { membershipNumber: true, fullName: true } },
        scenarioAllocations: true,
      },
      orderBy: { totalDividend: "desc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
    }),
    db.dividendAllocation.count({ where }),
  ]);
  return paginate(items, total, opts.page, opts.pageSize);
}

/** Members excluded from this declaration entirely (zero dividend under every active scenario),
 * with the reason recorded at declare time — see declareOrRecomputeDraft's exclusionReason. Only
 * meaningful for new-shape (scenario-engine) declarations; old-shape ones never created a
 * zero-dividend row at all, so this is simply empty for them. */
export async function listExcludedMembers(ctx: Ctx, declarationId: string) {
  requireView(ctx);
  return db.dividendAllocation.findMany({
    where: { declarationId, totalDividend: { lte: 0 } },
    include: { member: { select: { membershipNumber: true, fullName: true } } },
    orderBy: { member: { fullName: "asc" } },
  });
}
