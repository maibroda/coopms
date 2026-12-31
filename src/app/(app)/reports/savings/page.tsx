import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getSavingsContributionsReport } from "@/lib/services/reports";
import { listMembers } from "@/lib/services/members";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { DEFAULT_PAGE_SIZE, parsePage } from "@/lib/pagination";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { MonthDropdown } from "@/components/month-dropdown";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function SavingsContributionsReportPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; asOf?: string; from?: string; to?: string; memberId?: string; page?: string }>;
}) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const mode = sp.mode === "range" ? "range" : "asOf";
  const page = parsePage(sp.page);

  const [report, members, settings] = await Promise.all([
    getSavingsContributionsReport(ctx, {
      mode,
      asOf: sp.asOf,
      from: sp.from,
      to: sp.to,
      memberId: sp.memberId,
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
    mode === "asOf"
      ? sp.asOf
        ? `As at ${sp.asOf}`
        : "As at today (all-time position)"
      : `${sp.from ?? "inception"} to ${sp.to ?? "today"}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Savings &amp; Contributions Report</h1>
          <p className="text-sm text-muted-foreground">
            Per-member opening/closing savings position. coopms tracks one savings stream per member (opening
            balance + posted contributions) — there is no separate withdrawal/adjustment concept, so those columns
            are always blank here rather than invented.
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/savings?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Savings & Contributions Report"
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
              <Button variant="outline" type="submit">
                Apply
              </Button>
              <Link href="/reports/savings">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Opening balance" value={naira(report.totals.opening)} />
          <Stat label="Contributions during period" value={naira(report.totals.duringPeriod)} />
          <Stat label="Closing balance" value={naira(report.totals.closing)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Per-member position</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>Opening balance</TH>
                <TH>Contributions during period</TH>
                <TH>Closing balance</TH>
              </TR>
            </THead>
            <TBody>
              {report.items.map((r) => (
                <TR key={r.memberId}>
                  <TD>
                    {r.memberName} <span className="text-xs text-muted-foreground">({r.membershipNumber})</span>
                  </TD>
                  <TD>{naira(r.openingBalance)}</TD>
                  <TD>{naira(r.contributionsDuringPeriod)}</TD>
                  <TD>{naira(r.closingBalance)}</TD>
                </TR>
              ))}
              {report.items.length === 0 && (
                <TR>
                  <TD colSpan={4} className="py-6 text-center text-muted-foreground">
                    No members match this filter.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD>Total</TD>
                <TD>{naira(report.totals.opening)}</TD>
                <TD>{naira(report.totals.duringPeriod)}</TD>
                <TD>{naira(report.totals.closing)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
        <div className="no-print">
          <PaginationControls
            page={report.page}
            totalPages={report.totalPages}
            total={report.total}
            searchParams={{ mode, asOf: sp.asOf, from: sp.from, to: sp.to, memberId: sp.memberId }}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Consolidated — by department</CardTitle>
            </CardHeader>
            <Table>
              <THead>
                <TR>
                  <TH>Department</TH>
                  <TH>Savings</TH>
                </TR>
              </THead>
              <TBody>
                {report.byDepartment.map((d) => (
                  <TR key={d.label}>
                    <TD>{d.label}</TD>
                    <TD>{naira(d.savings)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Consolidated — by region</CardTitle>
            </CardHeader>
            <Table>
              <THead>
                <TR>
                  <TH>Region</TH>
                  <TH>Savings</TH>
                </TR>
              </THead>
              <TBody>
                {report.byRegion.map((d) => (
                  <TR key={d.label}>
                    <TD>{d.label}</TD>
                    <TD>{naira(d.savings)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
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
  const active = currentMode === mode;
  return (
    <Link href={`/reports/savings?${params.toString()}`}>
      <Button variant={active ? "default" : "outline"} size="sm" type="button">
        {label}
      </Button>
    </Link>
  );
}
