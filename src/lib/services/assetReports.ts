import { db } from "@/lib/db";
import { num, round2, sum } from "@/lib/money";
import { DEFAULT_PAGE_SIZE, paginate, type Paginated } from "@/lib/pagination";
import {
  PROPERTY_HELD_FOR_SALE_CODE,
  ASSET_INSTALMENT_RECEIVABLE_CODE,
  ASSET_SALE_GAIN_CODE,
  ASSET_INTEREST_INCOME_CODE,
  ASSET_ADMIN_CHARGE_INCOME_CODE,
  ASSET_LATE_PENALTY_INCOME_CODE,
  ASSET_CANCELLATION_FEE_INCOME_CODE,
} from "./ledger";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import type { AssetCategory, AssetAcquisitionStatus, AssetAllocationStatus } from "@prisma/client";

function requireView(ctx: Ctx) {
  if (!can(ctx.role, "reports.view")) throw new ForbiddenError("reports.view");
}

function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

/** Plain {from?, to?} ISO-date window — unlike reports.ts's month-bucketed ReportWindow, every
 * date field this module reports against (acquisitionDate, allocatedAt, paidOn, entryDate) is an
 * arbitrary real date, not a fixed monthly cycle, so there's no "as-at month" to snap to. */
export interface AssetReportPeriod {
  from?: string;
  to?: string;
}

function dateWhere(period: AssetReportPeriod): { gte?: Date; lte?: Date } | undefined {
  const where: { gte?: Date; lte?: Date } = {};
  if (period.from) where.gte = new Date(period.from);
  if (period.to) where.lte = new Date(`${period.to}T23:59:59.999Z`);
  return Object.keys(where).length ? where : undefined;
}

// ---------------------------------------------------------------------------------------------
// 1. Asset Summary — one row per AssetAcquisition, rolling up its units and allocations.
// ---------------------------------------------------------------------------------------------

export interface AssetSummaryReportRow {
  assetId: string;
  title: string;
  category: AssetCategory;
  status: AssetAcquisitionStatus;
  acquisitionDate: Date;
  acquisitionCost: number;
  sellingPrice: number;
  totalUnits: number;
  unitsAllocated: number;
  unitsAvailable: number;
  totalCollected: number;
  totalOutstanding: number;
}

export interface AssetSummaryReport extends Paginated<AssetSummaryReportRow> {
  totals: { acquisitionCost: number; sellingPrice: number; totalCollected: number; totalOutstanding: number };
}

export async function getAssetSummaryReport(
  ctx: Ctx,
  opts: AssetReportPeriod & { category?: string; status?: string; page?: number; pageSize?: number },
): Promise<AssetSummaryReport> {
  requireView(ctx);
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;

  const where = {
    category: opts.category ? (opts.category as AssetCategory) : undefined,
    status: opts.status ? (opts.status as AssetAcquisitionStatus) : undefined,
    acquisitionDate: dateWhere(opts),
    ...orgScope(ctx),
  };

  const [assets, total] = await Promise.all([
    db.assetAcquisition.findMany({
      where,
      include: {
        units: {
          include: {
            allocations: { where: { status: { not: "CANCELLED" } }, select: { outstandingBalance: true, totalPayable: true } },
          },
        },
      },
      orderBy: { acquisitionDate: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.assetAcquisition.count({ where }),
  ]);

  const rows: AssetSummaryReportRow[] = assets.map((a) => {
    const allocations = a.units.flatMap((u) => u.allocations);
    const totalOutstanding = sum(allocations.map((al) => num(al.outstandingBalance)));
    const totalPayable = sum(allocations.map((al) => num(al.totalPayable)));
    return {
      assetId: a.id,
      title: a.title,
      category: a.category,
      status: a.status,
      acquisitionDate: a.acquisitionDate,
      acquisitionCost: num(a.acquisitionCost),
      sellingPrice: num(a.sellingPrice),
      totalUnits: a.totalUnits,
      unitsAllocated: a.units.filter((u) => u.status !== "AVAILABLE").length,
      unitsAvailable: a.units.filter((u) => u.status === "AVAILABLE").length,
      totalCollected: round2(totalPayable - totalOutstanding),
      totalOutstanding: round2(totalOutstanding),
    };
  });

  const totals = {
    acquisitionCost: sum(rows.map((r) => r.acquisitionCost)),
    sellingPrice: sum(rows.map((r) => r.sellingPrice)),
    totalCollected: sum(rows.map((r) => r.totalCollected)),
    totalOutstanding: sum(rows.map((r) => r.totalOutstanding)),
  };

  return { ...paginate(rows, total, page, pageSize), totals };
}

// ---------------------------------------------------------------------------------------------
// 2. Member Asset Purchase — one row per member, aggregated across their allocations.
// ---------------------------------------------------------------------------------------------

export interface MemberAssetPurchaseReportRow {
  memberId: string;
  membershipNumber: string;
  memberName: string;
  unitsHeld: number;
  totalCommitted: number;
  totalPaid: number;
  totalOutstanding: number;
}

export interface MemberAssetPurchaseReport extends Paginated<MemberAssetPurchaseReportRow> {
  totals: { totalCommitted: number; totalPaid: number; totalOutstanding: number };
}

export async function getMemberAssetPurchaseReport(
  ctx: Ctx,
  opts: AssetReportPeriod & { memberId?: string; page?: number; pageSize?: number },
): Promise<MemberAssetPurchaseReport> {
  requireView(ctx);
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;

  const ownerRows = await db.assetAllocationOwner.findMany({
    where: {
      memberId: opts.memberId,
      allocation: { status: { not: "CANCELLED" }, allocatedAt: dateWhere(opts) },
      ...orgScope(ctx),
    },
    include: {
      member: { select: { fullName: true, membershipNumber: true } },
      allocation: { select: { sellingPrice: true, totalPayable: true, outstandingBalance: true } },
    },
  });

  const byMember = new Map<
    string,
    { membershipNumber: string; memberName: string; unitsHeld: number; totalCommitted: number; totalPaid: number; totalOutstanding: number }
  >();
  for (const o of ownerRows) {
    const share = num(o.sharePercent) / 100;
    const committed = round2(num(o.allocation.sellingPrice) * share);
    const outstanding = round2(num(o.allocation.outstandingBalance ?? o.allocation.sellingPrice) * share);
    const payable = o.allocation.totalPayable != null ? round2(num(o.allocation.totalPayable) * share) : committed;
    const paid = round2(payable - outstanding);
    const existing = byMember.get(o.memberId) ?? {
      membershipNumber: o.member.membershipNumber,
      memberName: o.member.fullName,
      unitsHeld: 0,
      totalCommitted: 0,
      totalPaid: 0,
      totalOutstanding: 0,
    };
    existing.unitsHeld += 1;
    existing.totalCommitted = round2(existing.totalCommitted + committed);
    existing.totalPaid = round2(existing.totalPaid + paid);
    existing.totalOutstanding = round2(existing.totalOutstanding + outstanding);
    byMember.set(o.memberId, existing);
  }

  const allRows: MemberAssetPurchaseReportRow[] = [...byMember.entries()]
    .map(([memberId, v]) => ({ memberId, ...v }))
    .sort((a, b) => a.memberName.localeCompare(b.memberName));

  const total = allRows.length;
  const rows = allRows.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);

  const totals = {
    totalCommitted: sum(allRows.map((r) => r.totalCommitted)),
    totalPaid: sum(allRows.map((r) => r.totalPaid)),
    totalOutstanding: sum(allRows.map((r) => r.totalOutstanding)),
  };

  return { ...paginate(rows, total, page, pageSize), totals };
}

// ---------------------------------------------------------------------------------------------
// 3. Instalment Collection — one row per AssetPayment within the window.
// ---------------------------------------------------------------------------------------------

export interface InstalmentCollectionReportRow {
  paymentId: string;
  paidOn: Date;
  assetTitle: string;
  unitLabel: string;
  ownerNames: string[];
  amount: number;
  principal: number;
  interest: number;
  channel: string;
  destinationAccountName: string;
}

export interface InstalmentCollectionReport extends Paginated<InstalmentCollectionReportRow> {
  totals: { amount: number; principal: number; interest: number };
}

export async function getInstalmentCollectionReport(
  ctx: Ctx,
  opts: AssetReportPeriod & { memberId?: string; page?: number; pageSize?: number },
): Promise<InstalmentCollectionReport> {
  requireView(ctx);
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;

  const where = {
    paidOn: dateWhere(opts),
    allocation: opts.memberId ? { owners: { some: { memberId: opts.memberId } } } : undefined,
    ...orgScope(ctx),
  };

  const [payments, total] = await Promise.all([
    db.assetPayment.findMany({
      where,
      include: {
        allocation: { include: { unit: { include: { asset: true } }, owners: { include: { member: true } } } },
        destinationAccount: { select: { name: true } },
      },
      orderBy: { paidOn: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.assetPayment.count({ where }),
  ]);

  const rows: InstalmentCollectionReportRow[] = payments.map((p) => ({
    paymentId: p.id,
    paidOn: p.paidOn,
    assetTitle: p.allocation.unit.asset.title,
    unitLabel: p.allocation.unit.unitLabel,
    ownerNames: p.allocation.owners.map((o) => o.member.fullName),
    amount: num(p.amount),
    principal: num(p.principal),
    interest: num(p.interest),
    channel: p.channel,
    destinationAccountName: p.destinationAccount.name,
  }));

  // Totals cover the whole filtered window, not just the current page.
  const allForTotals = await db.assetPayment.aggregate({ where, _sum: { amount: true, principal: true, interest: true } });
  const totals = {
    amount: num(allForTotals._sum.amount),
    principal: num(allForTotals._sum.principal),
    interest: num(allForTotals._sum.interest),
  };

  return { ...paginate(rows, total, page, pageSize), totals };
}

// ---------------------------------------------------------------------------------------------
// 4. Asset Allocation — one row per AssetAllocation, operational detail.
// ---------------------------------------------------------------------------------------------

export interface AssetAllocationReportRow {
  allocationId: string;
  assetTitle: string;
  unitLabel: string;
  ownerNames: string[];
  allocatedAt: Date;
  status: AssetAllocationStatus;
  sellingPrice: number;
  totalPayable: number | null;
  outstandingBalance: number | null;
}

export interface AssetAllocationReport extends Paginated<AssetAllocationReportRow> {
  totals: { sellingPrice: number; totalPayable: number; outstandingBalance: number };
}

export async function getAssetAllocationReport(
  ctx: Ctx,
  opts: AssetReportPeriod & { memberId?: string; status?: string; page?: number; pageSize?: number },
): Promise<AssetAllocationReport> {
  requireView(ctx);
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;

  const where = {
    status: opts.status ? (opts.status as AssetAllocationStatus) : undefined,
    allocatedAt: dateWhere(opts),
    owners: opts.memberId ? { some: { memberId: opts.memberId } } : undefined,
    ...orgScope(ctx),
  };

  const [allocations, total] = await Promise.all([
    db.assetAllocation.findMany({
      where,
      include: { unit: { include: { asset: true } }, owners: { include: { member: true } } },
      orderBy: { allocatedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.assetAllocation.count({ where }),
  ]);

  const rows: AssetAllocationReportRow[] = allocations.map((a) => ({
    allocationId: a.id,
    assetTitle: a.unit.asset.title,
    unitLabel: a.unit.unitLabel,
    ownerNames: a.owners.map((o) => o.member.fullName),
    allocatedAt: a.allocatedAt,
    status: a.status,
    sellingPrice: num(a.sellingPrice),
    totalPayable: a.totalPayable != null ? num(a.totalPayable) : null,
    outstandingBalance: a.outstandingBalance != null ? num(a.outstandingBalance) : null,
  }));

  const totals = {
    sellingPrice: sum(rows.map((r) => r.sellingPrice)),
    totalPayable: sum(rows.map((r) => r.totalPayable ?? 0)),
    outstandingBalance: sum(rows.map((r) => r.outstandingBalance ?? 0)),
  };

  return { ...paginate(rows, total, page, pageSize), totals };
}

// ---------------------------------------------------------------------------------------------
// 6. Financial — ledger-rooted movement on this module's own account codes within the window.
//    (Default/Arrears is report 5 — reuses getAssetArrears from assetPayments.ts as-is, no
//    separate service function needed here.)
// ---------------------------------------------------------------------------------------------

const FINANCIAL_REPORT_CODES = [
  PROPERTY_HELD_FOR_SALE_CODE,
  ASSET_INSTALMENT_RECEIVABLE_CODE,
  ASSET_SALE_GAIN_CODE,
  ASSET_INTEREST_INCOME_CODE,
  ASSET_ADMIN_CHARGE_INCOME_CODE,
  ASSET_LATE_PENALTY_INCOME_CODE,
  ASSET_CANCELLATION_FEE_INCOME_CODE,
] as const;

export interface AssetFinancialReportLine {
  code: string;
  name: string;
  debit: number;
  credit: number;
  net: number;
}

export interface AssetFinancialReport {
  lines: AssetFinancialReportLine[];
  totalIncomeRecognized: number;
  netReceivableMovement: number;
}

export async function getAssetFinancialReport(ctx: Ctx, period: AssetReportPeriod): Promise<AssetFinancialReport> {
  requireView(ctx);

  const accounts = await db.account.findMany({ where: { code: { in: [...FINANCIAL_REPORT_CODES] }, ...orgScope(ctx) } });
  const lines = await db.journalEntryLine.findMany({
    where: {
      accountId: { in: accounts.map((a) => a.id) },
      journalEntry: { voidedAt: null, entryDate: dateWhere(period) },
      ...orgScope(ctx),
    },
    include: { account: true },
  });

  const byAccount = new Map<string, AssetFinancialReportLine>();
  for (const a of accounts) {
    byAccount.set(a.id, { code: a.code, name: a.name, debit: 0, credit: 0, net: 0 });
  }
  for (const line of lines) {
    const row = byAccount.get(line.accountId);
    if (!row) continue;
    row.debit = round2(row.debit + num(line.debit));
    row.credit = round2(row.credit + num(line.credit));
    row.net = round2(row.credit - row.debit);
  }

  const result = [...byAccount.values()].sort((a, b) => a.code.localeCompare(b.code));
  const incomeCodes: string[] = [
    ASSET_SALE_GAIN_CODE,
    ASSET_INTEREST_INCOME_CODE,
    ASSET_ADMIN_CHARGE_INCOME_CODE,
    ASSET_LATE_PENALTY_INCOME_CODE,
    ASSET_CANCELLATION_FEE_INCOME_CODE,
  ];
  const totalIncomeRecognized = round2(result.filter((l) => incomeCodes.includes(l.code)).reduce((s, l) => s + l.net, 0));
  const receivable = result.find((l) => l.code === ASSET_INSTALMENT_RECEIVABLE_CODE);
  const netReceivableMovement = receivable ? round2(receivable.debit - receivable.credit) : 0;

  return { lines: result, totalIncomeRecognized, netReceivableMovement };
}
