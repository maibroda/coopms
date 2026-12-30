import { db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { DividendCalculationBasis, InactiveMemberTreatment, NewJoinerTreatment } from "@prisma/client";

function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "dividend.manage")) throw new ForbiddenError("dividend.manage");
}
function requireView(ctx: Ctx) {
  if (!can(ctx.role, "dividend.view")) throw new ForbiddenError("dividend.view");
}

/** Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection (lib/db.ts). */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

/**
 * Seeds the two scenarios already in production use (SAVINGS 60%, LOAN_REPAYMENT 40%, both
 * *_TOTAL basis) the first time this is read, if the table is still empty — same
 * "create defaults on first read" pattern getSettings() already uses for CooperativeSettings.
 * Ensures "60:40 must remain available" holds with zero behavior change until an Admin edits it.
 */
async function ensureDefaults() {
  const count = await db.dividendAllocationScenario.count();
  if (count > 0) return;
  // skipDuplicates (not just the count check above) so this is safe to call concurrently — several
  // test workers (or requests) hitting an empty table at the same moment must not both insert the
  // same `key`, which is unique; without it, whichever loses the race hits a unique-constraint error.
  await db.dividendAllocationScenario.createMany({
    skipDuplicates: true,
    data: [
      {
        key: "SAVINGS",
        label: "Savings",
        percentage: 0.6,
        calculationBasis: "SAVINGS_TOTAL",
        inactiveMemberTreatment: "EXCLUDE",
        newJoinerTreatment: "PRORATE",
        sortOrder: 0,
      },
      {
        key: "LOAN_REPAYMENT",
        label: "Loan repayments",
        percentage: 0.4,
        calculationBasis: "LOAN_REPAYMENT_TOTAL",
        inactiveMemberTreatment: "EXCLUDE",
        newJoinerTreatment: "PRORATE",
        sortOrder: 1,
      },
    ],
  });
}

export async function listScenarios(ctx: Ctx) {
  requireView(ctx);
  await ensureDefaults();
  return db.dividendAllocationScenario.findMany({ where: orgScope(ctx), orderBy: { sortOrder: "asc" } });
}

/** Active scenarios' percentages, read live — used both to validate before declaring and to
 * show the running total in the configuration UI. */
export async function activeScenariosSum(ctx: Ctx): Promise<number> {
  requireView(ctx);
  await ensureDefaults();
  const active = await db.dividendAllocationScenario.findMany({ where: { isActive: true, ...orgScope(ctx) } });
  return round2(active.reduce((a, s) => a + num(s.percentage), 0) * 100);
}

function validatePercentage(p: number) {
  if (!(p >= 0) || p > 1) throw new Error("Percentage must be between 0% and 100%.");
}

export interface ScenarioInput {
  key: string;
  label: string;
  percentage: number;
  calculationBasis: DividendCalculationBasis;
  minQualifyingBalance?: number | null;
  inactiveMemberTreatment: InactiveMemberTreatment;
  newJoinerTreatment: NewJoinerTreatment;
}

export async function createScenario(ctx: Ctx, input: ScenarioInput) {
  requireManage(ctx);
  if (!input.key.trim() || !input.label.trim()) throw new Error("Key and label are required.");
  validatePercentage(input.percentage);
  const sortOrder = (await db.dividendAllocationScenario.count()) + 1;
  const row = await db.dividendAllocationScenario.create({
    data: {
      key: input.key.trim().toUpperCase().replace(/\s+/g, "_"),
      label: input.label.trim(),
      percentage: input.percentage,
      calculationBasis: input.calculationBasis,
      minQualifyingBalance: input.minQualifyingBalance ?? null,
      inactiveMemberTreatment: input.inactiveMemberTreatment,
      newJoinerTreatment: input.newJoinerTreatment,
      sortOrder,
      ...orgScope(ctx),
    },
  });
  await logAudit(ctx, { action: "DIVIDEND_SCENARIO_CREATED", entityType: "DividendAllocationScenario", entityId: row.id, after: row });
  return row;
}

export async function updateScenario(ctx: Ctx, id: string, input: Omit<ScenarioInput, "key">) {
  requireManage(ctx);
  if (!input.label.trim()) throw new Error("Label is required.");
  validatePercentage(input.percentage);
  const before = await db.dividendAllocationScenario.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  const row = await db.dividendAllocationScenario.update({
    where: { id, ...orgScope(ctx) },
    data: {
      label: input.label.trim(),
      percentage: input.percentage,
      calculationBasis: input.calculationBasis,
      minQualifyingBalance: input.minQualifyingBalance ?? null,
      inactiveMemberTreatment: input.inactiveMemberTreatment,
      newJoinerTreatment: input.newJoinerTreatment,
    },
  });
  await logAudit(ctx, { action: "DIVIDEND_SCENARIO_UPDATED", entityType: "DividendAllocationScenario", entityId: id, before, after: row });
  return row;
}

export async function setScenarioActive(ctx: Ctx, id: string, isActive: boolean) {
  requireManage(ctx);
  const row = await db.dividendAllocationScenario.update({ where: { id, ...orgScope(ctx) }, data: { isActive } });
  await logAudit(ctx, {
    action: isActive ? "DIVIDEND_SCENARIO_ENABLED" : "DIVIDEND_SCENARIO_DISABLED",
    entityType: "DividendAllocationScenario",
    entityId: id,
    after: { isActive },
  });
  return row;
}

/** Only a scenario never used by any declaration can be removed outright — once a
 * DividendScenarioSnapshot references its key, disable it instead so history stays intact. */
export async function deleteScenario(ctx: Ctx, id: string) {
  requireManage(ctx);
  const scenario = await db.dividendAllocationScenario.findUniqueOrThrow({ where: { id, ...orgScope(ctx) } });
  const used = await db.dividendScenarioSnapshot.findFirst({ where: { scenarioKey: scenario.key, ...orgScope(ctx) } });
  if (used) throw new Error(`"${scenario.label}" has been used in a past declaration and cannot be deleted — disable it instead.`);
  await db.dividendAllocationScenario.delete({ where: { id, ...orgScope(ctx) } });
  await logAudit(ctx, { action: "DIVIDEND_SCENARIO_DELETED", entityType: "DividendAllocationScenario", entityId: id, before: scenario });
}
