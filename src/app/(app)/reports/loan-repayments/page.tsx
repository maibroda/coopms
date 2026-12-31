import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getLoanRepaymentReport } from "@/lib/services/reports";
import { listMembers } from "@/lib/services/members";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { periodName } from "@/lib/dates";
import { DEFAULT_PAGE_SIZE, parsePage } from "@/lib/pagination";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { MonthDropdown } from "@/components/month-dropdown";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function LoanRepaymentReportPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; asOf?: string; from?: string; to?: string; memberId?: string; status?: string; page?: string }>;
}) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const mode = sp.mode === "range" ? "range" : "asOf";
  const page = parsePage(sp.page);

  const [report, members, settings] = await Promise.all([
    getLoanRepaymentReport(ctx, {
      mode,
      asOf: sp.asOf,
      from: sp.from,
      to: sp.to,
      memberId: sp.memberId,
      status: sp.status,
      page,
      pageSize: DEFAULT_PAGE_SIZE,
    }),
    listMembers(ctx),
    getCachedSettings(ctx),
  ]);

  const exportParams = new URLSearchParams();
  exportParams.set("mode", mode);
  if (sp.asOf) exportParams.set("asOf", sp.asOf);
  if (sp.from) exportParams.set("from", sp.from);
  if (sp.to) exportParams.set("to", sp.to);
  if (sp.memberId) exportParams.set("memberId", sp.memberId);

  const periodLabel =
    mode === "asOf" ? (sp.asOf ? `As at ${sp.asOf}` : "As at today (all-time position)") : `${sp.from ?? "inception"} to ${sp.to ?? "today"}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Loan Repayment Report</h1>
          <p className="text-sm text-muted-foreground">
            Opening/closing outstanding principal per loan, with interest and penalties shown separately — not the
            combined principal+interest figure used for collection (Loan.outstandingBalance).
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/loan-repayments?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Loan Repayment Report"
          periodLabel={periodLabel}
          generatedBy={ctx.name}
        />

        <Card className="no-print">
          <CardContent className="space-y-3 p-4">
            <div className="flex gap-2 text-sm">
              <ModeLink mode="asOf" currentMode={mode} sp={sp} label="As-at date" />
              <ModeLink mode="range" currentMode={mode} sp={sp} label="Period range" />
            </div>
            <form className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="mode" value={mode} />
              {mode === "asOf" ? (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground/80">As at</label>
                  <MonthDropdown name="asOf" defaultValue={sp.asOf} />
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground/80">From</label>
                    <MonthDropdown name="from" defaultValue={sp.from} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground/80">To</label>
                    <MonthDropdown name="to" defaultValue={sp.to} />
                  </div>
                </>
              )}
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground/80">Member</label>
                <Select name="memberId" defaultValue={sp.memberId ?? ""} className="h-9 w-48 text-sm">
                  <option value="">All members</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground/80">Status</label>
                <Select name="status" defaultValue={sp.status ?? ""} className="h-9 w-36 text-sm">
                  <option value="">All (excl. pending/rejected)</option>
                  <option value="ACTIVE">Active</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="DEFAULTED">Defaulted</option>
                  <option value="RESTRUCTURED">Restructured</option>
                </Select>
              </div>
              <Button variant="outline" type="submit">
                Apply
              </Button>
              <Link href="/reports/loan-repayments">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Principal repaid" value={naira(report.totals.principalRepaid)} />
          <Stat label="Interest repaid" value={naira(report.totals.interestRepaid)} />
          <Stat label="Penalties/charges" value={naira(report.totals.penalties)} />
          <Stat label="Total repaid" value={naira(report.totals.totalRepaid)} />
          <Stat label="Closing outstanding principal" value={naira(report.totals.closingOutstandingPrincipal)} />
          <Stat label="Outstanding interest" value={naira(report.totals.outstandingInterest)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Per-loan repayment detail</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>Loan amount</TH>
                <TH>Disbursed</TH>
                <TH>Status</TH>
                <TH>Opening principal</TH>
                <TH>Principal repaid</TH>
                <TH>Interest repaid</TH>
                <TH>Penalties</TH>
                <TH>Total repaid</TH>
                <TH>Closing principal</TH>
                <TH>Outstanding interest</TH>
              </TR>
            </THead>
            <TBody>
              {report.items.map((r) => (
                <TR key={r.loanId}>
                  <TD>
                    {r.memberName} <span className="text-xs text-muted-foreground">({r.membershipNumber})</span>
                  </TD>
                  <TD>{naira(r.loanAmount)}</TD>
                  <TD>{periodName(r.disbursementDate)}</TD>
                  <TD>
                    <StatusBadge status={r.status} />
                  </TD>
                  <TD>{naira(r.openingOutstandingPrincipal)}</TD>
                  <TD>{naira(r.principalRepaid)}</TD>
                  <TD>{naira(r.interestRepaid)}</TD>
                  <TD>{r.penalties ? naira(r.penalties) : "—"}</TD>
                  <TD>{naira(r.totalRepaid)}</TD>
                  <TD>{naira(r.closingOutstandingPrincipal)}</TD>
                  <TD>{naira(r.outstandingInterest)}</TD>
                </TR>
              ))}
              {report.items.length === 0 && (
                <TR>
                  <TD colSpan={11} className="py-6 text-center text-muted-foreground">
                    No loans match this filter.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD colSpan={5}>Total</TD>
                <TD>{naira(report.totals.principalRepaid)}</TD>
                <TD>{naira(report.totals.interestRepaid)}</TD>
                <TD>{naira(report.totals.penalties)}</TD>
                <TD>{naira(report.totals.totalRepaid)}</TD>
                <TD>{naira(report.totals.closingOutstandingPrincipal)}</TD>
                <TD>{naira(report.totals.outstandingInterest)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
        <div className="no-print">
          <PaginationControls
            page={report.page}
            totalPages={report.totalPages}
            total={report.total}
            searchParams={{ mode, asOf: sp.asOf, from: sp.from, to: sp.to, memberId: sp.memberId, status: sp.status }}
          />
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}

function ModeLink({
  mode,
  currentMode,
  sp,
  label,
}: {
  mode: "asOf" | "range";
  currentMode: string;
  sp: Record<string, string | undefined>;
  label: string;
}) {
  const params = new URLSearchParams();
  params.set("mode", mode);
  if (sp.memberId) params.set("memberId", sp.memberId);
  if (sp.status) params.set("status", sp.status);
  const active = currentMode === mode;
  return (
    <Link href={`/reports/loan-repayments?${params.toString()}`}>
      <Button variant={active ? "default" : "outline"} size="sm" type="button">
        {label}
      </Button>
    </Link>
  );
}
