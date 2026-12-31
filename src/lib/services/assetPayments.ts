import { db, type Db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { calcAssetInstalmentSchedule, type InstalmentFrequency, type RepaymentType } from "@/lib/calc";
import { logAudit } from "./auditLog";
import { syncOwnershipStage } from "./assetOwnership";
import { getCachedAssetPurchaseSettings } from "./settings";
import { notifyMany, activeStaffUserIds } from "./notifications";
import {
  postJournalEntry,
  ensureAssetAcquisitionAccounts,
  PROPERTY_HELD_FOR_SALE_CODE,
  ASSET_INSTALMENT_RECEIVABLE_CODE,
  ASSET_SALE_GAIN_CODE,
  ASSET_INTEREST_INCOME_CODE,
  ASSET_ADMIN_CHARGE_INCOME_CODE,
  ASSET_LATE_PENALTY_INCOME_CODE,
  type JournalEntryLineInput,
} from "./ledger";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AssetPaymentChannel, Prisma } from "@prisma/client";

function requirePerm(ctx: Ctx, perm: "assetAcquisition.view" | "assetAcquisition.manage" | "self.request") {
  if (!can(ctx.role, perm)) throw new ForbiddenError(perm);
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

async function accountIdByCode(tx: Db | Prisma.TransactionClient, code: string, ctx: Ctx): Promise<string> {
  const account = await tx.account.findFirstOrThrow({ where: { code, ...orgScope(ctx) } });
  return account.id;
}

/** Roughly converts an instalment count + frequency into month-equivalent term length, for
 * comparing against AssetPurchaseSettings.maxInstalmentMonths (which is expressed in months
 * regardless of the plan's actual cadence). */
function approxTermMonths(numberOfInstalments: number, frequency: InstalmentFrequency, customIntervalDays?: number): number {
  switch (frequency) {
    case "MONTHLY":
      return numberOfInstalments;
    case "QUARTERLY":
      return numberOfInstalments * 3;
    case "WEEKLY":
      return (numberOfInstalments * 7) / 30;
    case "BIWEEKLY":
      return (numberOfInstalments * 14) / 30;
    case "CUSTOM":
      return (numberOfInstalments * (customIntervalDays ?? 0)) / 30;
  }
}

export interface GenerateScheduleInput {
  depositAmount?: number;
  interestRate?: number;
  frequency: InstalmentFrequency;
  customIntervalDays?: number;
  numberOfInstalments: number;
  startDate: Date;
  repaymentType?: RepaymentType;
}

/**
 * Turns an allocated unit into a concrete payment plan: validates the deposit and term against
 * AssetPurchaseSettings, builds the persisted instalment schedule, and posts the one journal
 * entry that converts the unit from inventory into a receivable — debiting the receivable for
 * everything the member will owe (deposit + admin charge + financed principal + interest) and
 * crediting the unit's cost basis back out of "property held for sale", the margin, the interest,
 * and the admin charge, all recognized immediately rather than deferred across the plan's life
 * (see calcAssetInstalmentSchedule's own doc comment for why the schedule itself is persisted).
 */
export async function generateInstalmentSchedule(ctx: Ctx, allocationId: string, input: GenerateScheduleInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  const allocation = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) }, include: { unit: { include: { asset: true } } } });
  if (allocation.status !== "ACTIVE") throw new Error("Only an active allocation can have a payment plan generated.");
  if (allocation.numberOfInstalments != null) throw new Error("A payment plan has already been generated for this allocation.");

  const settings = await getCachedAssetPurchaseSettings(ctx);
  const sellingPrice = num(allocation.sellingPrice);
  const asset = allocation.unit.asset;

  const depositAmount = round2(input.depositAmount ?? (sellingPrice * settings.minDepositPercent) / 100);
  const minDeposit = round2((sellingPrice * settings.minDepositPercent) / 100);
  if (depositAmount < minDeposit) {
    throw new Error(`Deposit must be at least ₦${minDeposit.toLocaleString()} (${settings.minDepositPercent}% of the selling price).`);
  }
  if (depositAmount > sellingPrice) throw new Error("Deposit cannot exceed the selling price.");

  const financedPrincipal = round2(sellingPrice - depositAmount);
  if (financedPrincipal > 0) {
    if (!Number.isInteger(input.numberOfInstalments) || input.numberOfInstalments < 1) {
      throw new Error("Number of instalments must be a whole number of at least 1.");
    }
    const termMonths = approxTermMonths(input.numberOfInstalments, input.frequency, input.customIntervalDays);
    if (termMonths > settings.maxInstalmentMonths) {
      throw new Error(`This term is too long — the policy caps instalment plans at ${settings.maxInstalmentMonths} months.`);
    }
  }

  const interestRate = input.interestRate ?? settings.defaultInterestRatePercent;
  if (interestRate < 0) throw new Error("Interest rate cannot be negative.");
  const adminChargeAmount = round2((sellingPrice * settings.adminChargePercent) / 100);
  const costBasis = round2((num(asset.acquisitionCost) + num(asset.acquisitionExpenses)) / asset.totalUnits);

  const calc = calcAssetInstalmentSchedule({
    sellingPrice,
    depositAmount,
    adminChargeAmount,
    interestRate,
    numberOfInstalments: input.numberOfInstalments,
    frequency: input.frequency,
    startDate: input.startDate,
    repaymentType: input.repaymentType,
    customIntervalDays: input.customIntervalDays,
  });

  return db.$transaction(async (tx) => {
    await ensureAssetAcquisitionAccounts(tx, ctx);
    const receivableId = await accountIdByCode(tx, ASSET_INSTALMENT_RECEIVABLE_CODE, ctx);
    const propertyId = await accountIdByCode(tx, PROPERTY_HELD_FOR_SALE_CODE, ctx);
    const gainId = await accountIdByCode(tx, ASSET_SALE_GAIN_CODE, ctx);
    const interestIncomeId = await accountIdByCode(tx, ASSET_INTEREST_INCOME_CODE, ctx);
    const adminIncomeId = await accountIdByCode(tx, ASSET_ADMIN_CHARGE_INCOME_CODE, ctx);

    const gain = round2(sellingPrice - costBasis);
    const lines: JournalEntryLineInput[] = [
      { accountId: receivableId, debit: calc.totalPayable, credit: 0 },
      { accountId: propertyId, debit: 0, credit: costBasis },
      gain >= 0 ? { accountId: gainId, debit: 0, credit: gain } : { accountId: gainId, debit: -gain, credit: 0 },
      ...(calc.totalInterest > 0 ? [{ accountId: interestIncomeId, debit: 0, credit: calc.totalInterest }] : []),
      ...(adminChargeAmount > 0 ? [{ accountId: adminIncomeId, debit: 0, credit: adminChargeAmount }] : []),
    ].filter((l) => l.debit > 0 || l.credit > 0);

    const entry = await postJournalEntry(
      ctx,
      {
        entryDate: input.startDate,
        reference: allocationId,
        memo: `Instalment plan generated: ${asset.title} — ${allocation.unit.unitLabel}`,
        lines,
      },
      tx,
    );

    await tx.assetInstalment.createMany({
      data: calc.schedule.map((r) => ({
        allocationId,
        periodIndex: r.periodIndex,
        kind: r.kind,
        dueDate: r.dueDate,
        principalDue: r.principal,
        interestDue: r.interest,
        amountDue: r.amountDue,
        ...orgScope(ctx),
      })),
    });

    const updated = await tx.assetAllocation.update({
      where: { id: allocationId, ...orgScope(ctx) },
      data: {
        costBasis,
        depositAmount,
        adminChargeAmount,
        interestRate,
        frequency: input.frequency,
        customIntervalDays: input.customIntervalDays ?? null,
        numberOfInstalments: input.numberOfInstalments,
        scheduleStartDate: input.startDate,
        totalInterest: calc.totalInterest,
        totalPayable: calc.totalPayable,
        periodicInstalment: calc.periodicInstalment,
        outstandingBalance: calc.totalPayable,
        scheduleJournalEntryId: entry.id,
        scheduleGeneratedById: ctx.userId,
        scheduleGeneratedAt: new Date(),
      },
      include: { instalments: { orderBy: { periodIndex: "asc" } } },
    });

    await syncOwnershipStage(tx, allocationId);
    await logAudit(ctx, { action: "ASSET_INSTALMENT_SCHEDULE_GENERATED", entityType: "AssetAllocation", entityId: allocationId, after: updated });
    return updated;
  });
}

export interface RecordPaymentInput {
  amount: number;
  paidOn: string;
  channel: AssetPaymentChannel;
  reference?: string | null;
  destinationAccountId: string;
  /** Explicit staff choice to close the plan out now — enables the early-repayment discount
   * (AssetPurchaseSettings.earlyRepaymentDiscountPercent) against any interest not yet collected.
   * Never applied implicitly just because an amount happens to cover the balance. */
  settleInFull?: boolean;
}

/** Charges a late penalty against the single next-due unpaid instalment, lazily at collection
 * time (never accrued continuously) — same "charged when eventually collected" shape as the
 * existing loan-deferment penalty. Folds the penalty into that row's amountDue exactly once
 * (penaltyAmount guards against a second late payment re-charging the same row) and posts a small
 * receivable/penalty-income entry for it, inside the caller's transaction. */
async function applyLatePenaltyIfDue(
  ctx: Ctx,
  tx: Prisma.TransactionClient,
  allocationId: string,
  paidOn: Date,
  settings: Awaited<ReturnType<typeof getCachedAssetPurchaseSettings>>,
): Promise<number> {
  if (settings.latePenaltyRatePercent <= 0) return 0;
  const nextDue = await tx.assetInstalment.findFirst({
    where: { allocationId, status: { in: ["PENDING", "PARTIALLY_PAID"] }, ...orgScope(ctx) },
    orderBy: { periodIndex: "asc" },
  });
  if (!nextDue || num(nextDue.penaltyAmount) > 0) return 0;
  const graceDeadline = new Date(nextDue.dueDate.getTime() + settings.gracePeriodDays * 24 * 60 * 60 * 1000);
  if (paidOn <= graceDeadline) return 0;

  const remaining = round2(num(nextDue.amountDue) - num(nextDue.amountPaid));
  const penalty = round2((remaining * settings.latePenaltyRatePercent) / 100);
  if (penalty <= 0) return 0;

  await tx.assetInstalment.update({
    where: { id: nextDue.id, ...orgScope(ctx) },
    data: { amountDue: round2(num(nextDue.amountDue) + penalty), penaltyAmount: penalty },
  });

  await ensureAssetAcquisitionAccounts(tx, ctx);
  const receivableId = await accountIdByCode(tx, ASSET_INSTALMENT_RECEIVABLE_CODE, ctx);
  const penaltyIncomeId = await accountIdByCode(tx, ASSET_LATE_PENALTY_INCOME_CODE, ctx);
  await postJournalEntry(
    ctx,
    {
      entryDate: paidOn,
      reference: allocationId,
      memo: `Late payment penalty — instalment #${nextDue.periodIndex + 1}`,
      lines: [
        { accountId: receivableId, debit: penalty, credit: 0 },
        { accountId: penaltyIncomeId, debit: 0, credit: penalty },
      ],
    },
    tx,
  );
  return penalty;
}

/**
 * Records a member's payment against an allocation's instalment plan: applies the amount across
 * unpaid/partially-paid instalments in due order (prorating principal/interest using each row's
 * own split, since the row already carries it), posts a simple debit-cash/credit-receivable entry
 * (everything else was already recognized when the schedule was generated), and updates the
 * allocation's outstandingBalance. `settleInFull` is the only path that can waive interest, via
 * AssetPurchaseSettings.earlyRepaymentDiscountPercent, and only when the plan hasn't yet reached
 * its final due date.
 */
export async function recordAssetPayment(ctx: Ctx, allocationId: string, input: RecordPaymentInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  if (!(input.amount > 0)) throw new Error("Amount must be greater than zero.");
  const existing = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) } });
  if (existing.status !== "ACTIVE") throw new Error("Only an active allocation can receive a payment.");
  if (existing.numberOfInstalments == null) throw new Error("Generate a payment plan before recording payments.");

  const paidOn = new Date(input.paidOn);
  const settings = await getCachedAssetPurchaseSettings(ctx);

  return db.$transaction(async (tx) => {
    // Re-read inside the transaction — not the pre-transaction `existing` — and guard the final
    // write below with a conditional update against this exact value, so a concurrent payment or
    // restructure that commits in between isn't silently clobbered by a stale balance.
    const allocation = await tx.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) } });
    if (allocation.status !== "ACTIVE") throw new Error("Only an active allocation can receive a payment.");
    const outstandingBalance = num(allocation.outstandingBalance);
    if (outstandingBalance <= 0) throw new Error("This allocation's payment plan is already fully settled.");

    const penalty = await applyLatePenaltyIfDue(ctx, tx, allocationId, paidOn, settings);
    const effectiveOutstanding = round2(outstandingBalance + penalty);

    const pending = await tx.assetInstalment.findMany({
      where: { allocationId, status: { in: ["PENDING", "PARTIALLY_PAID"] }, ...orgScope(ctx) },
      orderBy: { periodIndex: "asc" },
    });

    let discountApplied = 0;
    let applied: number;

    if (input.settleInFull) {
      const lastDueDate = pending.length ? pending[pending.length - 1].dueDate : paidOn;
      const isEarly = paidOn < lastDueDate && settings.earlyRepaymentDiscountPercent > 0;
      if (isEarly) {
        const remainingInterest = pending.reduce((sum, i) => {
          const remaining = round2(num(i.amountDue) - num(i.amountPaid));
          const ratio = num(i.amountDue) > 0 ? num(i.interestDue) / num(i.amountDue) : 0;
          return sum + round2(remaining * ratio);
        }, 0);
        discountApplied = round2(remainingInterest * (settings.earlyRepaymentDiscountPercent / 100));
      }
      applied = round2(effectiveOutstanding - discountApplied);
      if (input.amount < applied) {
        throw new Error(`Settling in full needs ₦${applied.toLocaleString()}${discountApplied > 0 ? ` (after a ₦${discountApplied.toLocaleString()} early-repayment discount)` : ""}.`);
      }
    } else {
      applied = Math.min(round2(input.amount), effectiveOutstanding);
    }

    let leftover = applied;
    let paymentPrincipal = 0;
    let paymentInterest = 0;
    for (const inst of pending) {
      if (leftover <= 0 && !input.settleInFull) break;
      const remaining = round2(num(inst.amountDue) - num(inst.amountPaid));
      if (remaining <= 0) continue;
      const portion = input.settleInFull ? remaining : Math.min(remaining, leftover);
      const ratio = num(inst.amountDue) > 0 ? num(inst.interestDue) / num(inst.amountDue) : 0;
      const interestPortion = round2(portion * ratio);
      const principalPortion = round2(portion - interestPortion);
      paymentPrincipal = round2(paymentPrincipal + principalPortion);
      paymentInterest = round2(paymentInterest + interestPortion);

      const newAmountPaid = round2(num(inst.amountPaid) + portion);
      await tx.assetInstalment.update({
        where: { id: inst.id, ...orgScope(ctx) },
        data: { amountPaid: newAmountPaid, status: newAmountPaid >= num(inst.amountDue) ? "PAID" : "PARTIALLY_PAID" },
      });
      if (!input.settleInFull) leftover = round2(leftover - portion);
    }

    const balanceAfter = round2(effectiveOutstanding - applied - discountApplied);

    await ensureAssetAcquisitionAccounts(tx, ctx);
    const receivableId = await accountIdByCode(tx, ASSET_INSTALMENT_RECEIVABLE_CODE, ctx);
    const entryLines: JournalEntryLineInput[] = [{ accountId: input.destinationAccountId, debit: applied, credit: 0 }, { accountId: receivableId, debit: 0, credit: applied }];
    const entry = await postJournalEntry(
      ctx,
      { entryDate: paidOn, reference: input.reference || allocationId, memo: `Instalment payment received — allocation ${allocationId}`, lines: entryLines },
      tx,
    );

    if (discountApplied > 0) {
      const interestIncomeId = await accountIdByCode(tx, ASSET_INTEREST_INCOME_CODE, ctx);
      await postJournalEntry(
        ctx,
        {
          entryDate: paidOn,
          reference: input.reference || allocationId,
          memo: `Early-repayment interest discount — allocation ${allocationId}`,
          lines: [
            { accountId: interestIncomeId, debit: discountApplied, credit: 0 },
            { accountId: receivableId, debit: 0, credit: discountApplied },
          ],
        },
        tx,
      );
    }

    const payment = await tx.assetPayment.create({
      data: {
        allocationId,
        amount: applied,
        principal: paymentPrincipal,
        interest: paymentInterest,
        discountApplied,
        paidOn,
        channel: input.channel,
        reference: input.reference || null,
        destinationAccountId: input.destinationAccountId,
        journalEntryId: entry.id,
        balanceAfter,
        recordedById: ctx.userId,
        ...orgScope(ctx),
      },
    });

    const result = await tx.assetAllocation.updateMany({
      where: { id: allocationId, outstandingBalance, ...orgScope(ctx) },
      data: { outstandingBalance: balanceAfter, status: balanceAfter <= 0 ? "COMPLETED" : undefined },
    });
    if (result.count === 0) {
      throw new Error("This allocation was just changed by another payment or restructure — refresh and try again.");
    }
    await syncOwnershipStage(tx, allocationId);

    await logAudit(ctx, {
      action: "ASSET_PAYMENT_RECORDED",
      entityType: "AssetAllocation",
      entityId: allocationId,
      before: { outstandingBalance },
      after: { outstandingBalance: balanceAfter, amountApplied: applied, discountApplied, completed: balanceAfter <= 0 },
    });
    return payment;
  });
}

/** Not a real signed-in user — AuditLog.actorId/actorName are plain strings with no foreign-key
 * constraint, so this is safe to log against. Used only by runAssetArrearsReminderSweep() below,
 * never exposed to a request. Mirrors dividendReminders.ts's identical SYSTEM_CTX. */
const SYSTEM_CTX: Ctx = { userId: "system", role: "ADMIN", name: "Automated scheduler", email: "system@coopms.local" };

export interface AssetArrearsRow {
  allocationId: string;
  assetTitle: string;
  unitLabel: string;
  ownerNames: string[];
  outstandingBalance: number;
  overdueAmount: number;
  daysOverdue: number;
  oldestOverdueDueDate: Date;
}

/**
 * Overdue status is computed live against AssetInstalment.dueDate (+ the configured grace
 * period), never persisted — so there's nothing to keep in sync and no stale "in default" flag
 * that could outlive a payment that clears it. Only ACTIVE allocations with a generated schedule
 * are considered; COMPLETED/CANCELLED ones have nothing left to be overdue on.
 */
export async function getAssetArrears(ctx: Ctx): Promise<AssetArrearsRow[]> {
  requirePerm(ctx, "assetAcquisition.view");
  const settings = await getCachedAssetPurchaseSettings(ctx);
  const now = new Date();
  const graceMs = settings.gracePeriodDays * 24 * 60 * 60 * 1000;

  const allocations = await db.assetAllocation.findMany({
    where: { status: "ACTIVE", numberOfInstalments: { not: null }, ...orgScope(ctx) },
    include: {
      unit: { include: { asset: true } },
      owners: { include: { member: true } },
      instalments: { where: { status: { in: ["PENDING", "PARTIALLY_PAID"] } }, orderBy: { periodIndex: "asc" } },
    },
  });

  const rows: AssetArrearsRow[] = [];
  for (const a of allocations) {
    const overdue = a.instalments.filter((i) => i.dueDate.getTime() + graceMs < now.getTime());
    if (overdue.length === 0) continue;
    const overdueAmount = round2(overdue.reduce((sum, i) => sum + round2(num(i.amountDue) - num(i.amountPaid)), 0));
    const oldest = overdue[0];
    const daysOverdue = Math.floor((now.getTime() - oldest.dueDate.getTime()) / (24 * 60 * 60 * 1000));
    rows.push({
      allocationId: a.id,
      assetTitle: a.unit.asset.title,
      unitLabel: a.unit.unitLabel,
      ownerNames: a.owners.map((o) => o.member.fullName),
      outstandingBalance: num(a.outstandingBalance),
      overdueAmount,
      daysOverdue,
      oldestOverdueDueDate: oldest.dueDate,
    });
  }
  return rows.sort((x, y) => y.daysOverdue - x.daysOverdue);
}

/**
 * Unattended sweep: notifies assetAcquisition.manage staff once per allocation that's newly (or
 * still, after a week) overdue. Idempotent via AssetAllocation.lastArrearsNotifiedAt — re-reminds
 * weekly rather than every time the scheduler runs, so an unresolved arrears case doesn't spam
 * staff daily. Never changes the allocation's own status — flagging a default is always a
 * deliberate staff action elsewhere, not something this sweep decides on its own.
 */
export async function runAssetArrearsReminderSweep(): Promise<{ notified: number }> {
  const arrears = await getAssetArrears(SYSTEM_CTX);
  const staleCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const staffIds = await activeStaffUserIds("assetAcquisition.manage");

  let notified = 0;
  for (const row of arrears) {
    const allocation = await db.assetAllocation.findUniqueOrThrow({ where: { id: row.allocationId } });
    if (allocation.lastArrearsNotifiedAt && allocation.lastArrearsNotifiedAt > staleCutoff) continue;

    if (staffIds.length > 0) {
      await notifyMany(staffIds, {
        category: "ASSET_INSTALMENT_OVERDUE",
        title: "Overdue asset instalment",
        body: `${row.assetTitle} — ${row.unitLabel} (${row.ownerNames.join(", ")}) is ${row.daysOverdue} day(s) overdue — ₦${row.overdueAmount.toLocaleString()} overdue, ₦${row.outstandingBalance.toLocaleString()} outstanding.`,
        linkHref: `/asset-allocations/${row.allocationId}`,
      });
    }
    await db.assetAllocation.update({ where: { id: row.allocationId }, data: { lastArrearsNotifiedAt: new Date() } });
    notified++;
  }
  return { notified };
}

export interface RestructureInput {
  interestRate: number;
  frequency: InstalmentFrequency;
  customIntervalDays?: number;
  numberOfInstalments: number;
  startDate: Date;
  repaymentType?: RepaymentType;
}

/**
 * Replaces the remaining, not-yet-settled part of an allocation's plan with a fresh amortization
 * over what's still owed — mirrors restructureLoan's "start a new schedule from what's left"
 * shape, adapted for AssetAllocation/AssetInstalment (which must persist in place, unlike Loan,
 * since the allocation row also carries the unit/ownership links). Every not-fully-paid
 * instalment row is marked SUPERSEDED (never deleted — preserves the original plan as audit
 * history) and replaced by new INSTALMENT rows computed over the remaining principal. The ledger
 * only needs the interest delta: outstandingBalance already equals remainingPrincipal +
 * remainingOldInterest (by construction — every payment/penalty that happened since schedule
 * generation is already folded into it), so the one adjusting entry needed is for
 * newTotalInterest vs. remainingOldInterest, in whichever direction the new terms moved it.
 */
export async function restructureAssetAllocation(ctx: Ctx, allocationId: string, input: RestructureInput) {
  requirePerm(ctx, "assetAcquisition.manage");
  const existing = await db.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) } });
  if (existing.status !== "ACTIVE") throw new Error("Only an active allocation can be restructured.");
  if (existing.numberOfInstalments == null) throw new Error("This allocation has no payment plan to restructure.");
  if (input.interestRate < 0) throw new Error("Interest rate cannot be negative.");
  if (!Number.isInteger(input.numberOfInstalments) || input.numberOfInstalments < 1) {
    throw new Error("Number of instalments must be a whole number of at least 1.");
  }
  const settings = await getCachedAssetPurchaseSettings(ctx);
  const termMonths = approxTermMonths(input.numberOfInstalments, input.frequency, input.customIntervalDays);
  if (termMonths > settings.maxInstalmentMonths) {
    throw new Error(`This term is too long — the policy caps instalment plans at ${settings.maxInstalmentMonths} months.`);
  }

  return db.$transaction(async (tx) => {
    // Re-read the allocation inside the transaction — not the pre-transaction `existing` — and
    // guard the final write below with a conditional update against this exact value, so a payment
    // or another restructure that commits in between isn't silently clobbered by a stale balance.
    const allocation = await tx.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) } });
    if (allocation.status !== "ACTIVE") throw new Error("Only an active allocation can be restructured.");
    const outstandingBalance = num(allocation.outstandingBalance);
    if (outstandingBalance <= 0) throw new Error("This allocation's plan is already fully settled — there's nothing to restructure.");

    const unpaid = await tx.assetInstalment.findMany({
      where: { allocationId, status: { in: ["PENDING", "PARTIALLY_PAID"] }, ...orgScope(ctx) },
      orderBy: { periodIndex: "asc" },
    });
    if (unpaid.length === 0) throw new Error("This allocation's plan is already fully settled — there's nothing to restructure.");

    const remainingPrincipal = round2(
      unpaid.reduce((sum, i) => {
        const remaining = round2(num(i.amountDue) - num(i.amountPaid));
        const ratio = num(i.amountDue) > 0 ? num(i.principalDue) / num(i.amountDue) : 0;
        return sum + round2(remaining * ratio);
      }, 0),
    );
    // Derived, not independently summed, so it always reconciles exactly against
    // outstandingBalance regardless of rounding in the principal/interest split above.
    const remainingOldInterest = round2(outstandingBalance - remainingPrincipal);

    await tx.assetInstalment.updateMany({ where: { id: { in: unpaid.map((i) => i.id) }, ...orgScope(ctx) }, data: { status: "SUPERSEDED" } });

    const maxPeriodIndex = await tx.assetInstalment.aggregate({ where: { allocationId, ...orgScope(ctx) }, _max: { periodIndex: true } });
    const nextPeriodIndex = (maxPeriodIndex._max.periodIndex ?? -1) + 1;

    const calc = calcAssetInstalmentSchedule({
      sellingPrice: remainingPrincipal,
      depositAmount: 0,
      adminChargeAmount: 0,
      interestRate: input.interestRate,
      numberOfInstalments: input.numberOfInstalments,
      frequency: input.frequency,
      startDate: input.startDate,
      repaymentType: input.repaymentType,
      customIntervalDays: input.customIntervalDays,
    });

    await tx.assetInstalment.createMany({
      data: calc.schedule.map((r, idx) => ({
        allocationId,
        periodIndex: nextPeriodIndex + idx,
        kind: r.kind,
        dueDate: r.dueDate,
        principalDue: r.principal,
        interestDue: r.interest,
        amountDue: r.amountDue,
        ...orgScope(ctx),
      })),
    });

    const newTotalInterest = calc.totalInterest;
    const interestDelta = round2(newTotalInterest - remainingOldInterest);
    if (interestDelta !== 0) {
      await ensureAssetAcquisitionAccounts(tx, ctx);
      const receivableId = await accountIdByCode(tx, ASSET_INSTALMENT_RECEIVABLE_CODE, ctx);
      const interestIncomeId = await accountIdByCode(tx, ASSET_INTEREST_INCOME_CODE, ctx);
      const memo = `Restructuring interest adjustment — allocation ${allocationId}`;
      await postJournalEntry(
        ctx,
        {
          entryDate: input.startDate,
          reference: allocationId,
          memo,
          lines:
            interestDelta > 0
              ? [
                  { accountId: receivableId, debit: interestDelta, credit: 0 },
                  { accountId: interestIncomeId, debit: 0, credit: interestDelta },
                ]
              : [
                  { accountId: interestIncomeId, debit: -interestDelta, credit: 0 },
                  { accountId: receivableId, debit: 0, credit: -interestDelta },
                ],
        },
        tx,
      );
    }

    const newOutstandingBalance = round2(remainingPrincipal + newTotalInterest);
    const result = await tx.assetAllocation.updateMany({
      where: { id: allocationId, outstandingBalance, ...orgScope(ctx) },
      data: {
        interestRate: input.interestRate,
        frequency: input.frequency,
        customIntervalDays: input.customIntervalDays ?? null,
        numberOfInstalments: input.numberOfInstalments,
        scheduleStartDate: input.startDate,
        totalInterest: newTotalInterest,
        // Lifetime total the member will have paid once settled: what's already been collected
        // (totalPayable - outstandingBalance, fixed by history) plus what's newly owed.
        totalPayable: round2(num(allocation.totalPayable) - outstandingBalance + newOutstandingBalance),
        periodicInstalment: calc.periodicInstalment,
        outstandingBalance: newOutstandingBalance,
      },
    });
    if (result.count === 0) {
      throw new Error("This allocation was just changed by another payment or restructure — refresh and try again.");
    }
    const updated = await tx.assetAllocation.findUniqueOrThrow({ where: { id: allocationId, ...orgScope(ctx) } });

    await syncOwnershipStage(tx, allocationId);
    await logAudit(ctx, {
      action: "ASSET_ALLOCATION_RESTRUCTURED",
      entityType: "AssetAllocation",
      entityId: allocationId,
      before: { outstandingBalance, totalInterest: num(allocation.totalInterest), numberOfInstalments: allocation.numberOfInstalments },
      after: { outstandingBalance: newOutstandingBalance, totalInterest: newTotalInterest, numberOfInstalments: input.numberOfInstalments, remainingPrincipal, interestDelta },
    });
    return updated;
  });
}

export async function listInstalments(ctx: Ctx, allocationId: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetInstalment.findMany({ where: { allocationId, ...orgScope(ctx) }, orderBy: { periodIndex: "asc" } });
}

export async function listPayments(ctx: Ctx, allocationId: string) {
  requirePerm(ctx, "assetAcquisition.view");
  return db.assetPayment.findMany({ where: { allocationId, ...orgScope(ctx) }, include: { destinationAccount: true }, orderBy: { paidOn: "desc" } });
}

/** Member-safe: a member's own purchases with their schedule and payment history, for the
 * self-service "my purchases" view — gated by self.request and filtered to allocations the
 * member co-owns, never exposing another member's plan. */
export async function listMyAssetAllocations(ctx: Ctx) {
  requirePerm(ctx, "self.request");
  if (!ctx.memberId) return [];
  return db.assetAllocation.findMany({
    where: { owners: { some: { memberId: ctx.memberId } }, numberOfInstalments: { not: null }, ...orgScope(ctx) },
    include: {
      unit: { include: { asset: true } },
      owners: { include: { member: true } },
      instalments: { orderBy: { periodIndex: "asc" } },
      payments: { orderBy: { paidOn: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });
}
