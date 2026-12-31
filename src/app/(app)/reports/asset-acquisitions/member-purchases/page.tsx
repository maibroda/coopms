import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getMemberAssetPurchaseReport } from "@/lib/services/assetReports";
import { listMembers } from "@/lib/services/members";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { DEFAULT_PAGE_SIZE, parsePage } from "@/lib/pagination";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function MemberAssetPurchaseReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; memberId?: string; page?: string }>;
}) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const page = parsePage(sp.page);

  const [report, members, settings] = await Promise.all([
    getMemberAssetPurchaseReport(ctx, { from: sp.from, to: sp.to, memberId: sp.memberId, page, pageSize: DEFAULT_PAGE_SIZE }),
    listMembers(ctx),
    getCachedSettings(ctx),
  ]);

  const exportParams = new URLSearchParams();
  if (sp.from) exportParams.set("from", sp.from);
  if (sp.to) exportParams.set("to", sp.to);
  if (sp.memberId) exportParams.set("memberId", sp.memberId);

  const periodLabel = sp.from || sp.to ? `${sp.from ?? "inception"} to ${sp.to ?? "today"}` : "All time";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Member Asset Purchase Report</h1>
          <p className="text-sm text-muted-foreground">Per-member rollup across every unit they hold (shares weighted for joint ownership).</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/asset-acquisitions/member-purchases?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Member Asset Purchase Report" periodLabel={periodLabel} generatedBy={ctx.name} />

        <Card className="no-print">
          <CardContent className="space-y-3 p-4">
            <form className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground/80">From</label>
                <Input type="date" name="from" defaultValue={sp.from} className="w-40" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground/80">To</label>
                <Input type="date" name="to" defaultValue={sp.to} className="w-40" />
              </div>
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
              <Link href="/reports/asset-acquisitions/member-purchases">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Total committed" value={naira(report.totals.totalCommitted)} />
          <Stat label="Total paid" value={naira(report.totals.totalPaid)} />
          <Stat label="Total outstanding" value={naira(report.totals.totalOutstanding)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Per-member detail</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>Units held</TH>
                <TH>Total committed</TH>
                <TH>Total paid</TH>
                <TH>Total outstanding</TH>
              </TR>
            </THead>
            <TBody>
              {report.items.map((r) => (
                <TR key={r.memberId}>
                  <TD>
                    {r.memberName} <span className="text-xs text-muted-foreground">({r.membershipNumber})</span>
                  </TD>
                  <TD>{r.unitsHeld}</TD>
                  <TD>{naira(r.totalCommitted)}</TD>
                  <TD>{naira(r.totalPaid)}</TD>
                  <TD>{naira(r.totalOutstanding)}</TD>
                </TR>
              ))}
              {report.items.length === 0 && (
                <TR>
                  <TD colSpan={5} className="py-6 text-center text-muted-foreground">
                    No member purchases match this filter.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD colSpan={2}>Total</TD>
                <TD>{naira(report.totals.totalCommitted)}</TD>
                <TD>{naira(report.totals.totalPaid)}</TD>
                <TD>{naira(report.totals.totalOutstanding)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
        <div className="no-print">
          <PaginationControls page={report.page} totalPages={report.totalPages} total={report.total} searchParams={{ from: sp.from, to: sp.to, memberId: sp.memberId }} />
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
