import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import { num, sum } from "@/lib/money";
import { periodName } from "@/lib/dates";
import { listMembers, totalSavings } from "./members";
import { listLoans } from "./loans";
import { listSales } from "./sales";
import { previewSchedule } from "./schedule";
import {
  getLoanInterestReport,
  getSalesInterestReport,
  getSavingsBreakdown,
  getLoanRepaymentPeriods,
  getIrregularRepaymentReport,
  getSavingsContributionsReport,
  getLoanRepaymentReport,
  getSalesReport,
  type ReportWindow,
} from "./reports";
import type { Ctx } from "@/lib/auth/context";
import type { DividendClaimStatus } from "@prisma/client";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import { getDeclaration, listDeclarations } from "./dividends";
import {
  getCashFlowStatement,
  getTrialBalance,
  getTradingAccount,
  getProfitOrLoss,
  getStatementOfFinancialPosition,
  getComparativeAnalysis,
  type ComparativeMovement,
} from "./financials";
import { getFixedAssetsAsOf } from "./fixedAssets";
import { listAuditLog } from "./auditLog";
import { listComplaints } from "./complaints";
import { listNotificationDeliveries } from "./notifications";
import { listPaymentClaims } from "./paymentClaims";
import { listAssets } from "./assetAcquisitions";
import { getAssetArrears } from "./assetPayments";
import {
  getAssetSummaryReport,
  getMemberAssetPurchaseReport,
  getInstalmentCollectionReport,
  getAssetAllocationReport,
  getAssetFinancialReport,
  type AssetReportPeriod,
} from "./assetReports";

function styleHeader(ws: ExcelJS.Worksheet) {
  ws.getRow(1).font = { bold: true };
}

async function toBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportMembersXlsx(ctx: Ctx): Promise<Buffer> {
  const members = await listMembers(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Members");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Full Name", key: "name", width: 26 },
    { header: "Gender", key: "gender", width: 10 },
    { header: "Member Type", key: "memberType", width: 12 },
    { header: "Region", key: "region", width: 16 },
    { header: "Department", key: "dept", width: 20 },
    { header: "Date Joined", key: "joined", width: 14 },
    { header: "Monthly Contribution", key: "mc", width: 20 },
    { header: "Savings Balance", key: "savings", width: 18 },
    { header: "Status", key: "status", width: 12 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Email", key: "email", width: 26 },
    { header: "Bank", key: "bank", width: 16 },
    { header: "Account Number", key: "acct", width: 16 },
  ];
  for (const m of members) {
    ws.addRow({
      no: m.membershipNumber,
      name: m.fullName,
      gender: m.gender,
      memberType: m.memberType,
      region: m.region,
      dept: m.department ?? "",
      joined: m.dateJoined.toISOString().slice(0, 10),
      mc: num(m.monthlyContribution),
      savings: await totalSavings(m.id),
      status: m.status,
      phone: m.phone ?? "",
      email: m.email ?? "",
      bank: m.bankName ?? "",
      acct: m.bankAccountNumber ?? "",
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportLoansXlsx(ctx: Ctx): Promise<Buffer> {
  const loans = await listLoans(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Loans");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Loan Amount", key: "amount", width: 16 },
    { header: "Rate %", key: "rate", width: 10 },
    { header: "Type", key: "type", width: 12 },
    { header: "Duration (months)", key: "duration", width: 16 },
    { header: "Start Month", key: "start", width: 14 },
    { header: "Monthly Repayment", key: "monthly", width: 18 },
    { header: "Outstanding Balance", key: "outstanding", width: 18 },
    { header: "Status", key: "status", width: 14 },
  ];
  for (const l of loans) {
    ws.addRow({
      no: l.member.membershipNumber,
      name: l.member.fullName,
      amount: num(l.loanAmount),
      rate: num(l.interestRate),
      type: l.repaymentType,
      duration: l.durationMonths,
      start: l.startMonth.toISOString().slice(0, 10),
      monthly: num(l.monthlyRepayment),
      outstanding: num(l.outstandingBalance),
      status: l.suspendedUntil ? "SUSPENDED" : l.status,
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportSalesXlsx(ctx: Ctx): Promise<Buffer> {
  const sales = await listSales(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Product Sales");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Item", key: "item", width: 26 },
    { header: "Category", key: "category", width: 14 },
    { header: "Cost", key: "cost", width: 14 },
    { header: "Start Month", key: "start", width: 14 },
    { header: "Monthly Deduction", key: "monthly", width: 18 },
    { header: "Outstanding Balance", key: "outstanding", width: 18 },
    { header: "Status", key: "status", width: 14 },
  ];
  for (const s of sales) {
    ws.addRow({
      no: s.member.membershipNumber,
      name: s.member.fullName,
      item: s.itemName,
      category: s.category,
      cost: num(s.cost),
      start: s.startMonth.toISOString().slice(0, 10),
      monthly: num(s.monthlyDeduction),
      outstanding: num(s.outstandingBalance),
      status: s.status,
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportAssetSummaryReportXlsx(ctx: Ctx, period: AssetReportPeriod & { category?: string; status?: string }): Promise<Buffer> {
  const report = await getAssetSummaryReport(ctx, { ...period, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Asset Summary");
  ws.columns = [
    { header: "Title", key: "title", width: 28 },
    { header: "Category", key: "category", width: 20 },
    { header: "Status", key: "status", width: 16 },
    { header: "Acquisition Date", key: "date", width: 16 },
    { header: "Acquisition Cost", key: "cost", width: 16 },
    { header: "Selling Price", key: "sellingPrice", width: 16 },
    { header: "Total Units", key: "units", width: 12 },
    { header: "Units Allocated", key: "allocated", width: 14 },
    { header: "Units Available", key: "available", width: 14 },
    { header: "Total Collected", key: "collected", width: 16 },
    { header: "Total Outstanding", key: "outstanding", width: 16 },
  ];
  for (const r of report.items) {
    ws.addRow({
      title: r.title,
      category: r.category,
      status: r.status,
      date: r.acquisitionDate.toISOString().slice(0, 10),
      cost: r.acquisitionCost,
      sellingPrice: r.sellingPrice,
      units: r.totalUnits,
      allocated: r.unitsAllocated,
      available: r.unitsAvailable,
      collected: r.totalCollected,
      outstanding: r.totalOutstanding,
    });
  }
  ws.addRow({});
  ws.addRow({ title: "Total", cost: report.totals.acquisitionCost, sellingPrice: report.totals.sellingPrice, collected: report.totals.totalCollected, outstanding: report.totals.totalOutstanding });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportMemberAssetPurchaseReportXlsx(ctx: Ctx, period: AssetReportPeriod & { memberId?: string }): Promise<Buffer> {
  const report = await getMemberAssetPurchaseReport(ctx, { ...period, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Member Asset Purchases");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Units Held", key: "units", width: 12 },
    { header: "Total Committed", key: "committed", width: 16 },
    { header: "Total Paid", key: "paid", width: 16 },
    { header: "Total Outstanding", key: "outstanding", width: 16 },
  ];
  for (const r of report.items) {
    ws.addRow({
      no: r.membershipNumber,
      name: r.memberName,
      units: r.unitsHeld,
      committed: r.totalCommitted,
      paid: r.totalPaid,
      outstanding: r.totalOutstanding,
    });
  }
  ws.addRow({});
  ws.addRow({ name: "Total", committed: report.totals.totalCommitted, paid: report.totals.totalPaid, outstanding: report.totals.totalOutstanding });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportInstalmentCollectionReportXlsx(ctx: Ctx, period: AssetReportPeriod & { memberId?: string }): Promise<Buffer> {
  const report = await getInstalmentCollectionReport(ctx, { ...period, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Instalment Collection");
  ws.columns = [
    { header: "Date Paid", key: "date", width: 14 },
    { header: "Asset", key: "asset", width: 26 },
    { header: "Unit", key: "unit", width: 14 },
    { header: "Owner(s)", key: "owners", width: 26 },
    { header: "Amount", key: "amount", width: 14 },
    { header: "Principal", key: "principal", width: 14 },
    { header: "Interest", key: "interest", width: 14 },
    { header: "Channel", key: "channel", width: 14 },
    { header: "Destination Account", key: "destination", width: 22 },
  ];
  for (const r of report.items) {
    ws.addRow({
      date: r.paidOn.toISOString().slice(0, 10),
      asset: r.assetTitle,
      unit: r.unitLabel,
      owners: r.ownerNames.join(", "),
      amount: r.amount,
      principal: r.principal,
      interest: r.interest,
      channel: r.channel,
      destination: r.destinationAccountName,
    });
  }
  ws.addRow({});
  ws.addRow({ asset: "Total", amount: report.totals.amount, principal: report.totals.principal, interest: report.totals.interest });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportAssetAllocationReportXlsx(ctx: Ctx, period: AssetReportPeriod & { memberId?: string; status?: string }): Promise<Buffer> {
  const report = await getAssetAllocationReport(ctx, { ...period, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Asset Allocations");
  ws.columns = [
    { header: "Asset", key: "asset", width: 26 },
    { header: "Unit", key: "unit", width: 14 },
    { header: "Owner(s)", key: "owners", width: 26 },
    { header: "Allocated", key: "date", width: 14 },
    { header: "Status", key: "status", width: 14 },
    { header: "Selling Price", key: "sellingPrice", width: 16 },
    { header: "Total Payable", key: "payable", width: 16 },
    { header: "Outstanding", key: "outstanding", width: 16 },
  ];
  for (const r of report.items) {
    ws.addRow({
      asset: r.assetTitle,
      unit: r.unitLabel,
      owners: r.ownerNames.join(", "),
      date: r.allocatedAt.toISOString().slice(0, 10),
      status: r.status,
      sellingPrice: r.sellingPrice,
      payable: r.totalPayable ?? "",
      outstanding: r.outstandingBalance ?? "",
    });
  }
  ws.addRow({});
  ws.addRow({ asset: "Total", sellingPrice: report.totals.sellingPrice, payable: report.totals.totalPayable, outstanding: report.totals.outstandingBalance });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportAssetArrearsReportXlsx(ctx: Ctx): Promise<Buffer> {
  const rows = await getAssetArrears(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Asset Default & Arrears");
  ws.columns = [
    { header: "Asset", key: "asset", width: 26 },
    { header: "Unit", key: "unit", width: 14 },
    { header: "Owner(s)", key: "owners", width: 26 },
    { header: "Oldest Overdue Due Date", key: "due", width: 20 },
    { header: "Days Overdue", key: "days", width: 14 },
    { header: "Overdue Amount", key: "overdue", width: 16 },
    { header: "Outstanding Balance", key: "outstanding", width: 18 },
  ];
  for (const r of rows) {
    ws.addRow({
      asset: r.assetTitle,
      unit: r.unitLabel,
      owners: r.ownerNames.join(", "),
      due: r.oldestOverdueDueDate.toISOString().slice(0, 10),
      days: r.daysOverdue,
      overdue: r.overdueAmount,
      outstanding: r.outstandingBalance,
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportAssetFinancialReportXlsx(ctx: Ctx, period: AssetReportPeriod): Promise<Buffer> {
  const report = await getAssetFinancialReport(ctx, period);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Asset Financial Summary");
  ws.columns = [
    { header: "Account Code", key: "code", width: 14 },
    { header: "Account Name", key: "name", width: 34 },
    { header: "Debit", key: "debit", width: 16 },
    { header: "Credit", key: "credit", width: 16 },
    { header: "Net", key: "net", width: 16 },
  ];
  for (const l of report.lines) {
    ws.addRow({ code: l.code, name: l.name, debit: l.debit, credit: l.credit, net: l.net });
  }
  ws.addRow({});
  ws.addRow({ name: "Total income recognized", net: report.totalIncomeRecognized });
  ws.addRow({ name: "Net instalment receivable movement", net: report.netReceivableMovement });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportAssetAcquisitionsXlsx(ctx: Ctx): Promise<Buffer> {
  const assets = await listAssets(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Asset Acquisitions");
  ws.columns = [
    { header: "Title", key: "title", width: 28 },
    { header: "Category", key: "category", width: 20 },
    { header: "Location", key: "location", width: 26 },
    { header: "Acquisition Cost", key: "cost", width: 18 },
    { header: "Acquisition Expenses", key: "expenses", width: 18 },
    { header: "Selling Price", key: "sellingPrice", width: 16 },
    { header: "Total Units", key: "units", width: 12 },
    { header: "Acquisition Date", key: "date", width: 16 },
    { header: "Funding Source", key: "fundingSource", width: 24 },
    { header: "Status", key: "status", width: 16 },
  ];
  for (const a of assets) {
    ws.addRow({
      title: a.title,
      category: a.category,
      location: a.location,
      cost: num(a.acquisitionCost),
      expenses: num(a.acquisitionExpenses),
      sellingPrice: num(a.sellingPrice),
      units: a.totalUnits,
      date: a.acquisitionDate.toISOString().slice(0, 10),
      fundingSource: a.fundingSourceAccount?.name ?? "",
      status: a.status,
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportScheduleXlsx(ctx: Ctx, month: Date): Promise<Buffer> {
  const preview = await previewSchedule(ctx, month);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(periodName(month));
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Department", key: "dept", width: 20 },
    { header: "Savings", key: "savings", width: 14 },
    { header: "Loan Repayment — Principal", key: "principal", width: 22 },
    { header: "Loan Repayment — Interest", key: "interest", width: 22 },
    { header: "Total Deduction", key: "total", width: 16 },
  ];
  for (const r of preview.rows) {
    ws.addRow({
      no: r.membershipNumber,
      name: r.fullName,
      dept: r.department ?? "",
      savings: r.savings,
      principal: r.loanPrincipal,
      interest: r.loanInterest,
      total: r.total,
    });
  }
  ws.addRow({});
  ws.addRow({
    name: "Total",
    savings: preview.totals.savings,
    principal: preview.totals.loanPrincipal,
    interest: preview.totals.loanInterest,
    total: preview.totals.total,
  });
  ws.getRow(ws.rowCount).font = { bold: true };
  styleHeader(ws);
  return toBuffer(wb);
}

/** A multi-sheet workbook mirroring the Reports page, for handing numbers to the board/auditors. */
export async function exportReportsXlsx(ctx: Ctx): Promise<Buffer> {
  if (!can(ctx.role, "reports.view")) throw new ForbiddenError("reports.view");
  const [contributions, loans, sales, loanRepayments] = await Promise.all([
    db.contribution.findMany({ include: { member: true } }),
    db.loan.findMany({ include: { member: true } }),
    db.productSale.findMany({ include: { member: true } }),
    db.loanRepayment.findMany(),
  ]);

  const disbursedLoans = loans.filter((l) => l.status !== "PENDING" && l.status !== "REJECTED");
  const disbursedSales = sales.filter((s) => s.status !== "PENDING" && s.status !== "REJECTED");
  const interestEarned = sum(loanRepayments.map((r) => num(r.interest)));

  const wb = new ExcelJS.Workbook();

  const loanSheet = wb.addWorksheet("Loan Report");
  loanSheet.columns = [
    { header: "Metric", key: "k", width: 30 },
    { header: "Value", key: "v", width: 20 },
  ];
  loanSheet.addRow({ k: "Loans granted", v: disbursedLoans.length });
  loanSheet.addRow({ k: "Total principal", v: sum(disbursedLoans.map((l) => num(l.loanAmount))) });
  loanSheet.addRow({ k: "Interest earned (posted)", v: interestEarned });
  loanSheet.addRow({ k: "Outstanding principal", v: sum(loans.filter((l) => l.status === "ACTIVE").map((l) => num(l.outstandingBalance))) });
  styleHeader(loanSheet);

  const byMember = new Map<string, { name: string; total: number }>();
  for (const c of contributions) {
    const cur = byMember.get(c.memberId) ?? { name: c.member.fullName, total: 0 };
    cur.total += num(c.amount);
    byMember.set(c.memberId, cur);
  }
  const contribSheet = wb.addWorksheet("Contributions by Member");
  contribSheet.columns = [
    { header: "Member", key: "name", width: 26 },
    { header: "Total Contributions", key: "total", width: 20 },
  ];
  for (const v of byMember.values()) contribSheet.addRow(v);
  styleHeader(contribSheet);

  const byCategory = new Map<string, { salesValue: number; interestEarned: number }>();
  for (const s of disbursedSales) {
    const cur = byCategory.get(s.category) ?? { salesValue: 0, interestEarned: 0 };
    cur.salesValue += num(s.cost);
    cur.interestEarned += num(s.totalInterest);
    byCategory.set(s.category, cur);
  }
  const salesSheet = wb.addWorksheet("Sales by Category");
  salesSheet.columns = [
    { header: "Category", key: "cat", width: 16 },
    { header: "Sales Value", key: "value", width: 18 },
    { header: "Interest Earned", key: "interest", width: 18 },
  ];
  for (const [cat, v] of byCategory) salesSheet.addRow({ cat, value: v.salesValue, interest: v.interestEarned });
  styleHeader(salesSheet);

  const incomeSheet = wb.addWorksheet("Income Report");
  incomeSheet.columns = [
    { header: "Source", key: "k", width: 26 },
    { header: "Amount", key: "v", width: 18 },
  ];
  const salesInterest = sum(disbursedSales.map((s) => num(s.totalInterest)));
  incomeSheet.addRow({ k: "Loan interest", v: interestEarned });
  incomeSheet.addRow({ k: "Sales interest (accrued)", v: salesInterest });
  incomeSheet.addRow({ k: "Total income", v: interestEarned + salesInterest });
  styleHeader(incomeSheet);

  const [loanInterest, salesInterestReport, savings, loanPeriods, irregular] = await Promise.all([
    getLoanInterestReport(ctx),
    getSalesInterestReport(ctx),
    getSavingsBreakdown(ctx),
    getLoanRepaymentPeriods(ctx),
    getIrregularRepaymentReport(ctx),
  ]);

  const loanInterestSheet = wb.addWorksheet("Loan Interest by Period");
  loanInterestSheet.columns = [
    { header: "Period", key: "period", width: 18 },
    { header: "Interest", key: "interest", width: 18 },
    { header: "Deferment Penalty", key: "penalty", width: 20 },
  ];
  loanInterestSheet.addRow({ period: "— Monthly —" });
  for (const m of loanInterest.monthly) loanInterestSheet.addRow({ period: m.label, interest: m.interest, penalty: m.penalty });
  loanInterestSheet.addRow({});
  loanInterestSheet.addRow({ period: "— Yearly —" });
  for (const y of loanInterest.yearly) loanInterestSheet.addRow({ period: String(y.year), interest: y.interest, penalty: y.penalty });
  styleHeader(loanInterestSheet);

  const salesInterestSheet = wb.addWorksheet("Sales Interest by Period");
  salesInterestSheet.columns = [
    { header: "Period", key: "period", width: 18 },
    { header: "Interest", key: "interest", width: 18 },
  ];
  salesInterestSheet.addRow({ period: "— Monthly —" });
  for (const m of salesInterestReport.monthly) salesInterestSheet.addRow({ period: m.label, interest: m.interest });
  salesInterestSheet.addRow({});
  salesInterestSheet.addRow({ period: "— Yearly —" });
  for (const y of salesInterestReport.yearly) salesInterestSheet.addRow({ period: String(y.year), interest: y.interest });
  styleHeader(salesInterestSheet);

  const savingsSheet = wb.addWorksheet("Savings by Dept & Region");
  savingsSheet.columns = [
    { header: "Department", key: "dept", width: 22 },
    { header: "Savings", key: "deptSavings", width: 18 },
    { header: "Region", key: "region", width: 18 },
    { header: "Savings ", key: "regionSavings", width: 18 },
  ];
  const maxRows = Math.max(savings.byDepartment.length, savings.byRegion.length);
  for (let i = 0; i < maxRows; i++) {
    savingsSheet.addRow({
      dept: savings.byDepartment[i]?.label ?? "",
      deptSavings: savings.byDepartment[i]?.savings ?? "",
      region: savings.byRegion[i]?.label ?? "",
      regionSavings: savings.byRegion[i]?.savings ?? "",
    });
  }
  styleHeader(savingsSheet);

  const periodsSheet = wb.addWorksheet("Loan Repayment Periods");
  periodsSheet.columns = [
    { header: "Member", key: "name", width: 26 },
    { header: "Loan Amount", key: "amount", width: 16 },
    { header: "Start", key: "start", width: 14 },
    { header: "End", key: "end", width: 14 },
    { header: "Installments Paid", key: "paid", width: 18 },
    { header: "Duration (months)", key: "duration", width: 18 },
    { header: "Status", key: "status", width: 14 },
  ];
  for (const l of loanPeriods) {
    periodsSheet.addRow({
      name: l.memberName,
      amount: l.loanAmount,
      start: periodName(l.startMonth),
      end: periodName(l.endMonth),
      paid: l.installmentsPaid,
      duration: l.durationMonths,
      status: l.status,
    });
  }
  styleHeader(periodsSheet);

  const irregularSheet = wb.addWorksheet("Irregular Repayments");
  irregularSheet.columns = [
    { header: "Member", key: "name", width: 26 },
    { header: "Member Status", key: "status", width: 14 },
    { header: "Outstanding", key: "outstanding", width: 16 },
    { header: "Payments Recorded", key: "count", width: 18 },
    { header: "Payment History", key: "history", width: 60 },
  ];
  for (const r of irregular) {
    irregularSheet.addRow({
      name: r.memberName,
      status: r.memberStatus,
      outstanding: r.outstandingBalance,
      count: r.monthsWithPayment,
      history: r.payments.map((p) => `${periodName(p.month)}: ${p.amount}`).join("; "),
    });
  }
  styleHeader(irregularSheet);

  return toBuffer(wb);
}

export async function exportSavingsContributionsXlsx(ctx: Ctx, window: ReportWindow): Promise<Buffer> {
  const report = await getSavingsContributionsReport(ctx, { ...window, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Savings & Contributions");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Opening Balance", key: "opening", width: 18 },
    { header: "Contributions During Period", key: "during", width: 24 },
    { header: "Closing Balance", key: "closing", width: 18 },
  ];
  for (const r of report.items) {
    ws.addRow({ no: r.membershipNumber, name: r.memberName, opening: r.openingBalance, during: r.contributionsDuringPeriod, closing: r.closingBalance });
  }
  ws.addRow({});
  ws.addRow({ name: "Total", opening: report.totals.opening, during: report.totals.duringPeriod, closing: report.totals.closing });
  styleHeader(ws);

  const deptSheet = wb.addWorksheet("By Department");
  deptSheet.columns = [
    { header: "Department", key: "label", width: 22 },
    { header: "Savings", key: "savings", width: 18 },
  ];
  for (const d of report.byDepartment) deptSheet.addRow(d);
  styleHeader(deptSheet);

  const regionSheet = wb.addWorksheet("By Region");
  regionSheet.columns = [
    { header: "Region", key: "label", width: 22 },
    { header: "Savings", key: "savings", width: 18 },
  ];
  for (const r of report.byRegion) regionSheet.addRow(r);
  styleHeader(regionSheet);

  return toBuffer(wb);
}

export async function exportLoanRepaymentXlsx(ctx: Ctx, window: ReportWindow): Promise<Buffer> {
  const report = await getLoanRepaymentReport(ctx, { ...window, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Loan Repayments");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Loan Amount", key: "loanAmount", width: 16 },
    { header: "Disbursed", key: "disbursed", width: 14 },
    { header: "Status", key: "status", width: 12 },
    { header: "Opening Outstanding Principal", key: "opening", width: 22 },
    { header: "Principal Repaid", key: "principal", width: 16 },
    { header: "Interest Repaid", key: "interest", width: 16 },
    { header: "Penalties/Charges", key: "penalties", width: 16 },
    { header: "Total Repaid", key: "total", width: 16 },
    { header: "Closing Outstanding Principal", key: "closing", width: 22 },
    { header: "Outstanding Interest", key: "outstandingInterest", width: 18 },
  ];
  for (const r of report.items) {
    ws.addRow({
      no: r.membershipNumber,
      name: r.memberName,
      loanAmount: r.loanAmount,
      disbursed: periodName(r.disbursementDate),
      status: r.status,
      opening: r.openingOutstandingPrincipal,
      principal: r.principalRepaid,
      interest: r.interestRepaid,
      penalties: r.penalties,
      total: r.totalRepaid,
      closing: r.closingOutstandingPrincipal,
      outstandingInterest: r.outstandingInterest,
    });
  }
  ws.addRow({});
  ws.addRow({
    name: "Total",
    principal: report.totals.principalRepaid,
    interest: report.totals.interestRepaid,
    penalties: report.totals.penalties,
    total: report.totals.totalRepaid,
    closing: report.totals.closingOutstandingPrincipal,
    outstandingInterest: report.totals.outstandingInterest,
  });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportSalesReportXlsx(ctx: Ctx, window: ReportWindow): Promise<Buffer> {
  const report = await getSalesReport(ctx, { ...window, page: 1, pageSize: Number.MAX_SAFE_INTEGER });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sales Report");
  ws.columns = [
    { header: "Membership No", key: "no", width: 16 },
    { header: "Member", key: "name", width: 26 },
    { header: "Item", key: "item", width: 20 },
    { header: "Category", key: "category", width: 14 },
    { header: "Transaction Date", key: "date", width: 16 },
    { header: "Gross Sales", key: "gross", width: 14 },
    { header: "Net Sales", key: "net", width: 14 },
    { header: "Amount Paid", key: "paid", width: 14 },
    { header: "Outstanding Receivable", key: "outstanding", width: 20 },
    { header: "Status", key: "status", width: 12 },
  ];
  for (const r of report.items) {
    ws.addRow({
      no: r.membershipNumber,
      name: r.memberName,
      item: r.itemName,
      category: r.category,
      date: periodName(r.transactionDate),
      gross: r.grossSales,
      net: r.netSales,
      paid: r.amountPaid,
      outstanding: r.outstandingReceivable,
      status: r.status,
    });
  }
  ws.addRow({});
  ws.addRow({
    name: "Total",
    gross: report.totals.grossSales,
    net: report.totals.netSales,
    paid: report.totals.amountPaid,
    outstanding: report.totals.outstandingReceivable,
  });
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportTrialBalanceXlsx(ctx: Ctx, year: number): Promise<Buffer> {
  const tb = await getTrialBalance(ctx, year);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Trial Balance ${year}`);
  ws.columns = [
    { header: "Particulars", key: "label", width: 40 },
    { header: "Debit", key: "debit", width: 18 },
    { header: "Credit", key: "credit", width: 18 },
  ];
  for (const l of tb.lines) {
    ws.addRow({ label: l.label, debit: l.debit || null, credit: l.credit || null });
  }
  ws.addRow({ label: "Total", debit: tb.totalDebit, credit: tb.totalCredit }).font = { bold: true };
  ws.addRow({});
  ws.addRow({ label: "Debit/credit difference (not expected to be zero — see Statement of Financial Position for the real balancing check)", debit: tb.debitCreditDifference });

  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportProfitAndLossXlsx(ctx: Ctx, year: number): Promise<Buffer> {
  const [trading, pl] = await Promise.all([getTradingAccount(ctx, year), getProfitOrLoss(ctx, year)]);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Profit or Loss ${year}`);
  ws.columns = [
    { header: "Particulars", key: "label", width: 44 },
    { header: "Amount", key: "amount", width: 20 },
  ];

  ws.addRow({ label: "Trading Account" }).font = { bold: true };
  ws.addRow({ label: "Sales of commodities", amount: trading.salesOfCommodities });
  ws.addRow({ label: "Purchases of commodities (COGAFS)", amount: trading.purchasesOfCommodities });
  ws.addRow({ label: "Less: closing stock", amount: trading.closingStock });
  ws.addRow({ label: "Cost of sales", amount: trading.costOfSales });
  ws.addRow({ label: "Trading surplus (transfer to consumer operations)", amount: trading.tradingSurplus }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Income" }).font = { bold: true };
  ws.addRow({ label: "Trading surplus", amount: pl.tradingSurplus });
  ws.addRow({ label: "Interest on loans — normal", amount: pl.interestOnLoansNormal });
  ws.addRow({ label: "Interest on loans — land", amount: pl.interestOnLoansLand });
  ws.addRow({ label: "TOTAL INCOME", amount: pl.totalIncome }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Expenses" }).font = { bold: true };
  for (const e of pl.expenses) {
    ws.addRow({ label: e.label, amount: e.amount });
  }
  ws.addRow({ label: "Audit & supervision fee (1% of total income)", amount: pl.auditSupervisionFee });
  ws.addRow({ label: "TOTAL EXPENSES", amount: pl.totalExpenses }).font = { bold: true };
  ws.addRow({ label: "SURPLUS OR DEFICIT", amount: pl.surplusOrDeficit }).font = { bold: true };

  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportFinancialPositionXlsx(ctx: Ctx, year: number): Promise<Buffer> {
  const sofp = await getStatementOfFinancialPosition(ctx, year);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Financial Position ${year}`);
  ws.columns = [
    { header: "Particulars", key: "label", width: 44 },
    { header: "Amount", key: "amount", width: 20 },
  ];

  ws.addRow({ label: "Assets" }).font = { bold: true };
  ws.addRow({ label: "Loan to members — normal", amount: sofp.assets.loanToMembersNormal });
  ws.addRow({ label: "Loan to members — other", amount: sofp.assets.loanToMembersOther });
  ws.addRow({ label: "Trade debtors", amount: sofp.assets.tradeDebtors });
  ws.addRow({ label: "Land debtors", amount: sofp.assets.landDebtors });
  ws.addRow({ label: "Fixed assets (net book value)", amount: sofp.assets.fixedAssetsNetBookValue });
  for (const b of sofp.assets.bankBalances) {
    ws.addRow({ label: `Bank balance — ${b.name}`, amount: b.balance });
  }
  ws.addRow({ label: "TOTAL ASSETS", amount: sofp.assets.totalAssets }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Equities" }).font = { bold: true };
  ws.addRow({ label: "Members' ordinary savings", amount: sofp.equities.membersOrdinarySavings });
  ws.addRow({ label: "Members' special savings", amount: sofp.equities.membersSpecialSavings });
  ws.addRow({ label: "Land deposit", amount: sofp.equities.landDeposit });
  ws.addRow({ label: "Reserve fund", amount: sofp.equities.reserveFund });
  ws.addRow({ label: "Education fund", amount: sofp.equities.educationFund });
  ws.addRow({ label: "TOTAL EQUITIES", amount: sofp.equities.totalEquities }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Liabilities" }).font = { bold: true };
  ws.addRow({ label: "Provision for audit & supervision fee", amount: sofp.liabilities.provisionForAsf });
  ws.addRow({ label: "Provision for dividend", amount: sofp.liabilities.provisionForDividend });
  ws.addRow({ label: "Provision for honorarium", amount: sofp.liabilities.provisionForHonorarium });
  ws.addRow({ label: "Provision for meeting expenses", amount: sofp.liabilities.provisionForMeetingExpenses });
  ws.addRow({ label: "TOTAL LIABILITIES", amount: sofp.liabilities.totalLiabilities }).font = { bold: true };
  ws.addRow({ label: "TOTAL EQUITIES & LIABILITIES", amount: sofp.equities.totalEquities + sofp.liabilities.totalLiabilities }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Balancing check (Assets − (Equities + Liabilities))", amount: sofp.check }).font = { bold: true };

  styleHeader(ws);
  return toBuffer(wb);
}

function comparativeRows(ws: ExcelJS.Worksheet, thisYear: ComparativeMovement, lastYear: ComparativeMovement) {
  const rows: { label: string; key: keyof ComparativeMovement }[] = [
    { label: "Balance to begin", key: "balanceToBegin" },
    { label: "During the year", key: "duringYear" },
    { label: "Less withdrawal / refund", key: "lessWithdrawalOrRefund" },
    { label: "Balance to end", key: "balanceToEnd" },
    { label: "Increase (decrease) over last year", key: "increaseDecrease" },
  ];
  for (const r of rows) {
    ws.addRow({
      label: r.label,
      thisYear: thisYear[r.key],
      lastYear: lastYear[r.key],
      pctChange: r.key === "increaseDecrease" ? thisYear.percentChange : null,
    });
  }
}

export async function exportComparativeAnalysisXlsx(ctx: Ctx, year: number): Promise<Buffer> {
  const comparative = await getComparativeAnalysis(ctx, year);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Comparative Analysis ${year}`);
  ws.columns = [
    { header: "Particulars", key: "label", width: 40 },
    { header: String(year), key: "thisYear", width: 18 },
    { header: String(year - 1), key: "lastYear", width: 18 },
    { header: "% change", key: "pctChange", width: 14 },
  ];

  ws.addRow({ label: "Ordinary Savings" }).font = { bold: true };
  comparativeRows(ws, comparative.savings.thisYear, comparative.savings.lastYear);
  ws.addRow({});

  ws.addRow({ label: "Loans" }).font = { bold: true };
  comparativeRows(ws, comparative.loans.thisYear, comparative.loans.lastYear);
  ws.addRow({});

  ws.addRow({ label: `Comparative Financial Ratios (${year})` }).font = { bold: true };
  ws.addRow({ label: "% of Expenses to Trading sales", thisYear: comparative.ratios.expenseToTradingSales });
  ws.addRow({ label: "% of Net Surplus to Trading sales", thisYear: comparative.ratios.surplusToTradingSales });
  ws.addRow({ label: "% of Loan Refund to Loan granted", thisYear: comparative.ratios.loanRefundToLoanGranted });
  ws.addRow({ label: "% of Expenses to Net Surplus", thisYear: comparative.ratios.expenseToSurplus });

  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportFixedAssetsXlsx(ctx: Ctx, year: number): Promise<Buffer> {
  const summary = await getFixedAssetsAsOf(ctx, year);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Fixed Assets ${year}`);
  ws.columns = [
    { header: "Label", key: "label", width: 30 },
    { header: "Category", key: "category", width: 18 },
    { header: "Cost", key: "cost", width: 16 },
    { header: "Accumulated Depreciation", key: "accumulatedDepreciation", width: 22 },
    { header: "Net Book Value", key: "netBookValue", width: 18 },
    { header: "Depreciation This Year", key: "depreciationChargeThisYear", width: 20 },
    { header: "Status", key: "status", width: 12 },
    { header: "Funding Source", key: "fundingSourceAccountName", width: 24 },
  ];
  for (const r of summary.rows) {
    ws.addRow({
      label: r.label,
      category: r.category,
      cost: r.cost,
      accumulatedDepreciation: r.accumulatedDepreciation,
      netBookValue: r.netBookValue,
      depreciationChargeThisYear: r.depreciationChargeThisYear,
      status: r.status,
      fundingSourceAccountName: r.fundingSourceAccountName,
    });
  }
  ws.addRow({
    label: "Total",
    cost: summary.totalCost,
    accumulatedDepreciation: summary.totalAccumulatedDepreciation,
    netBookValue: summary.totalNetBookValue,
    depreciationChargeThisYear: summary.totalDepreciationChargeThisYear,
  }).font = { bold: true };

  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportCashFlowXlsx(ctx: Ctx, year: number): Promise<Buffer> {
  const cf = await getCashFlowStatement(ctx, year);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Cash Flow ${year}`);
  ws.columns = [
    { header: "Line", key: "label", width: 44 },
    { header: "Amount", key: "amount", width: 20 },
  ];

  ws.addRow({ label: "Operating activities" }).font = { bold: true };
  ws.addRow({ label: "Surplus / (deficit) for the year", amount: cf.operating.surplusOrDeficit });
  ws.addRow({ label: "Add back: depreciation", amount: cf.operating.depreciationAddBack });
  ws.addRow({ label: "(Increase) / decrease in loans to members", amount: -cf.operating.increaseInLoansToMembers });
  ws.addRow({ label: "(Increase) / decrease in trade debtors", amount: -cf.operating.increaseInTradeDebtors });
  ws.addRow({ label: "(Increase) / decrease in land debtors", amount: -cf.operating.increaseInLandDebtors });
  ws.addRow({ label: "Increase / (decrease) in members' ordinary savings", amount: cf.operating.increaseInMembersOrdinarySavings });
  ws.addRow({ label: "NET CASH FROM OPERATING ACTIVITIES", amount: cf.operating.netCashFromOperating }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Investing activities" }).font = { bold: true };
  ws.addRow({ label: "Acquisition of fixed assets", amount: cf.investing.fixedAssetAcquisitions });
  ws.addRow({ label: "Proceeds from disposal of fixed assets", amount: cf.investing.fixedAssetDisposalProceeds });
  ws.addRow({ label: "NET CASH FROM INVESTING ACTIVITIES", amount: cf.investing.netCashFromInvesting }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "Financing activities" }).font = { bold: true };
  ws.addRow({ label: "Dividends paid", amount: cf.financing.dividendsPaid });
  ws.addRow({ label: "Increase / (decrease) in members' special savings", amount: cf.financing.increaseInMembersSpecialSavings });
  ws.addRow({ label: "Increase / (decrease) in land deposit", amount: cf.financing.increaseInLandDeposit });
  ws.addRow({ label: "NET CASH FROM FINANCING ACTIVITIES", amount: cf.financing.netCashFromFinancing }).font = { bold: true };
  ws.addRow({});

  ws.addRow({ label: "NET INCREASE / (DECREASE) IN CASH", amount: cf.netIncreaseInCash }).font = { bold: true };
  ws.addRow({ label: "Cash at start of year", amount: cf.cashAtStart ?? "Not recorded" });
  ws.addRow({ label: "Cash at end of year", amount: cf.cashAtEnd });
  ws.addRow({
    label: "Balancing check (Cash at end − Cash at start − Net increase in cash)",
    amount: cf.check ?? "Not recorded (no opening balance)",
  });

  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportDividendDeclarationsXlsx(ctx: Ctx): Promise<Buffer> {
  const declarations = await listDeclarations(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Dividend Declarations");
  ws.columns = [
    { header: "Year", key: "year", width: 10 },
    { header: "Declared Surplus", key: "declaredSurplus", width: 20 },
    { header: "Dividend Amount", key: "dividendAmount", width: 20 },
    { header: "Members", key: "members", width: 12 },
    { header: "Method", key: "method", width: 24 },
    { header: "Status", key: "status", width: 14 },
  ];
  for (const d of declarations) {
    ws.addRow({
      year: d.year,
      declaredSurplus: num(d.declaredSurplus),
      dividendAmount: num(d.dividendAmount),
      members: d._count.allocations,
      method: d.distributionMethod === "AUTOMATIC_BANK" ? "Automatic Bank Payment" : "Member Claim-Based",
      status: d.status,
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportDividendAllocationsXlsx(ctx: Ctx, declarationId: string): Promise<Buffer> {
  const declaration = await getDeclaration(ctx, declarationId);
  const allocations = await db.dividendAllocation.findMany({
    where: { declarationId },
    include: { member: { select: { membershipNumber: true, fullName: true } }, scenarioAllocations: true },
    orderBy: { totalDividend: "desc" },
  });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Dividend ${declaration.year}`);
  const isNewShape = declaration.scenarioSnapshots.length > 0;

  if (isNewShape) {
    const scenarioKeys = declaration.scenarioSnapshots.map((s) => ({ key: s.scenarioKey, label: s.label }));
    ws.columns = [
      { header: "Membership No", key: "no", width: 16 },
      { header: "Member", key: "name", width: 28 },
      ...scenarioKeys.map((s) => ({ header: `${s.label} Dividend`, key: s.key, width: 20 })),
      { header: "Total Dividend", key: "total", width: 18 },
      { header: "Excluded — Reason", key: "reason", width: 40 },
    ];
    for (const a of allocations) {
      const byKey = new Map(a.scenarioAllocations.map((sa) => [sa.scenarioKey, num(sa.allocatedAmount)]));
      const row: Record<string, string | number> = {
        no: a.member.membershipNumber,
        name: a.member.fullName,
        total: num(a.totalDividend),
        reason: a.exclusionReason ?? "",
      };
      for (const s of scenarioKeys) row[s.key] = byKey.get(s.key) ?? 0;
      ws.addRow(row);
    }
    const totalRow: Record<string, string | number> = { name: "TOTAL", total: sum(allocations.map((a) => num(a.totalDividend))) };
    for (const s of scenarioKeys) {
      const snapshot = declaration.scenarioSnapshots.find((sn) => sn.scenarioKey === s.key);
      totalRow[s.key] = snapshot ? num(snapshot.poolAmount) - num(snapshot.unallocatedPool) : 0;
    }
    const totalRowAdded = ws.addRow(totalRow);
    totalRowAdded.font = { bold: true };
  } else {
    ws.columns = [
      { header: "Membership No", key: "no", width: 16 },
      { header: "Member", key: "name", width: 28 },
      { header: "Eligible Savings", key: "savings", width: 18 },
      { header: "Eligible Repayments", key: "repayments", width: 20 },
      { header: "Savings Dividend", key: "savingsDiv", width: 18 },
      { header: "Repayment Dividend", key: "repaymentDiv", width: 20 },
      { header: "Total Dividend", key: "total", width: 18 },
    ];
    for (const a of allocations) {
      ws.addRow({
        no: a.member.membershipNumber,
        name: a.member.fullName,
        savings: num(a.eligibleSavings),
        repayments: num(a.eligibleRepayments),
        savingsDiv: num(a.savingsDividend),
        repaymentDiv: num(a.repaymentDividend),
        total: num(a.totalDividend),
      });
    }
    const totalRow = ws.addRow({
      name: "TOTAL",
      savings: num(declaration.totalEligibleSavings),
      repayments: num(declaration.totalEligibleRepayments),
      savingsDiv: sum(allocations.map((a) => num(a.savingsDividend))),
      repaymentDiv: sum(allocations.map((a) => num(a.repaymentDividend))),
      total: sum(allocations.map((a) => num(a.totalDividend))),
    });
    totalRow.font = { bold: true };
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportDividendClaimsXlsx(
  ctx: Ctx,
  declarationId: string,
  opts: { statuses?: DividendClaimStatus[] } = {},
): Promise<Buffer> {
  const declaration = await getDeclaration(ctx, declarationId);
  const claims = await db.dividendClaim.findMany({
    where: { declarationId, status: opts.statuses?.length ? { in: opts.statuses } : undefined },
    include: { member: { select: { membershipNumber: true, fullName: true } } },
    orderBy: { createdAt: "asc" },
  });
  const allocations = await db.dividendAllocation.findMany({ where: { declarationId } });
  const totalByMember = new Map(allocations.map((a) => [a.memberId, num(a.totalDividend)]));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Claims ${declaration.year}`);
  ws.columns = [
    { header: "Member ID", key: "no", width: 16 },
    { header: "Member Name", key: "name", width: 26 },
    { header: "Distribution Method", key: "method", width: 20 },
    { header: "Total Dividend Entitlement", key: "total", width: 22 },
    { header: "Bank Name", key: "bank", width: 18 },
    { header: "Account Number", key: "acct", width: 16 },
    { header: "Account Name", key: "acctName", width: 24 },
    { header: "Bank Verified By", key: "bankVerifiedBy", width: 22 },
    { header: "Claim Reference", key: "ref", width: 24 },
    { header: "Claim Date", key: "claimDate", width: 14 },
    { header: "Payment Status", key: "status", width: 20 },
    { header: "Approved By", key: "approvedBy", width: 22 },
    { header: "Payment Reference", key: "payRef", width: 22 },
    { header: "Proof of Payment File", key: "proofFile", width: 28 },
    { header: "Note", key: "note", width: 32 },
  ];
  const methodLabel = declaration.distributionMethod === "AUTOMATIC_BANK" ? "Automatic Bank Payment" : "Member Claim-Based";
  for (const c of claims) {
    ws.addRow({
      no: c.member.membershipNumber,
      name: c.member.fullName,
      method: methodLabel,
      total: totalByMember.get(c.memberId) ?? 0,
      bank: c.bankName ?? "",
      acct: c.bankAccountNumber ?? "",
      acctName: c.bankAccountName ?? "",
      bankVerifiedBy: c.bankVerifiedByName ?? "",
      ref: c.claimReference ?? "",
      claimDate: c.claimedAt ? c.claimedAt.toISOString().slice(0, 10) : "",
      status: c.status,
      approvedBy: c.approvedByName ?? "",
      payRef: c.paymentReference ?? "",
      proofFile: c.proofOfPaymentFileName ?? "",
      note: c.status === "CANCELLED" ? `Cancelled by ${c.cancelledByName ?? "?"}: ${c.cancelReason ?? ""}` : (c.disputeNote ?? ""),
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportAuditLogXlsx(ctx: Ctx): Promise<Buffer> {
  const entries = await listAuditLog(ctx, { take: 10000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Audit Log");
  ws.columns = [
    { header: "When", key: "when", width: 22 },
    { header: "Actor", key: "actor", width: 24 },
    { header: "Action", key: "action", width: 28 },
    { header: "Entity Type", key: "entityType", width: 18 },
    { header: "Entity ID", key: "entityId", width: 28 },
  ];
  for (const e of entries) {
    ws.addRow({
      when: e.createdAt.toLocaleString("en-NG"),
      actor: e.actorName,
      action: e.action.replace(/_/g, " "),
      entityType: e.entityType,
      entityId: e.entityId,
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportComplaintsXlsx(ctx: Ctx): Promise<Buffer> {
  const complaints = await listComplaints(ctx);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Complaints");
  ws.columns = [
    { header: "Member", key: "member", width: 24 },
    { header: "Subject", key: "subject", width: 28 },
    { header: "Description", key: "description", width: 40 },
    { header: "Status", key: "status", width: 14 },
    { header: "Filed", key: "createdAt", width: 18 },
    { header: "Escalated", key: "escalatedAt", width: 18 },
    { header: "Resolved", key: "resolvedAt", width: 18 },
    { header: "Notes", key: "notes", width: 50 },
  ];
  for (const c of complaints) {
    ws.addRow({
      member: c.member.fullName,
      subject: c.subject,
      description: c.description,
      status: c.status,
      createdAt: c.createdAt.toLocaleString("en-NG"),
      escalatedAt: c.escalatedAt ? c.escalatedAt.toLocaleString("en-NG") : "",
      resolvedAt: c.resolvedAt ? c.resolvedAt.toLocaleString("en-NG") : "",
      notes: c.notes.map((n) => `[${n.createdAt.toLocaleString("en-NG")}] ${n.authorName}: ${n.body}`).join(" | "),
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportNotificationLogXlsx(ctx: Ctx): Promise<Buffer> {
  const deliveries = await listNotificationDeliveries(ctx, { take: 10000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Notification Log");
  ws.columns = [
    { header: "When", key: "when", width: 22 },
    { header: "Channel", key: "channel", width: 10 },
    { header: "Target", key: "target", width: 28 },
    { header: "Recipient", key: "recipient", width: 24 },
    { header: "Category", key: "category", width: 24 },
    { header: "Status", key: "status", width: 12 },
    { header: "Error", key: "error", width: 40 },
  ];
  for (const d of deliveries) {
    ws.addRow({
      when: d.createdAt.toLocaleString("en-NG"),
      channel: d.channel,
      target: d.target,
      recipient: d.recipientName ?? "",
      category: d.category.replace(/_/g, " "),
      status: d.status,
      error: d.error ?? "",
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}

export async function exportPaymentClaimsXlsx(ctx: Ctx): Promise<Buffer> {
  const claims = await listPaymentClaims(ctx, { take: 10000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Payment Claims");
  ws.columns = [
    { header: "Member", key: "member", width: 24 },
    { header: "For", key: "for", width: 20 },
    { header: "Amount", key: "amount", width: 16 },
    { header: "Paid On", key: "paidOn", width: 14 },
    { header: "Reference", key: "reference", width: 24 },
    { header: "Submitted", key: "submittedAt", width: 18 },
    { header: "Status", key: "status", width: 12 },
    { header: "Reviewed By", key: "reviewerName", width: 20 },
    { header: "Rejection Reason", key: "rejectionReason", width: 40 },
  ];
  for (const c of claims) {
    ws.addRow({
      member: c.member.fullName,
      for: c.target === "LOAN" ? `Loan (${num(c.loan?.loanAmount ?? 0)})` : "Savings",
      amount: num(c.amount),
      paidOn: c.paidOn.toLocaleDateString("en-NG"),
      reference: c.reference,
      submittedAt: c.submittedAt.toLocaleString("en-NG"),
      status: c.status,
      reviewerName: c.reviewerName ?? "",
      rejectionReason: c.rejectionReason ?? "",
    });
  }
  styleHeader(ws);
  return toBuffer(wb);
}
