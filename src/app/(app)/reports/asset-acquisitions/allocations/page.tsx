import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getAssetAllocationReport } from "@/lib/services/assetReports";
import { listMembers } from "@/lib/services/members";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { DEFAULT_PAGE_SIZE, parsePage } from "@/lib/pagination";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function AssetAllocationReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; memberId?: string; status?: string; page?: string }>;
}) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const page = parsePage(sp.page);

  const [report, members, settings] = await Promise.all([
    getAssetAllocationReport(ctx, { from: sp.from, to: sp.to, memberId: sp.memberId, status: sp.status, page, pageSize: DEFAULT_PAGE_SIZE }),
    listMembers(ctx),
    getCachedSettings(ctx),
  ]);

  const exportParams = new URLSearchParams();
  if (sp.from) exportParams.set("from", sp.from);
  if (sp.to) exportParams.set("to", sp.to);
  if (sp.memberId) exportParams.set("memberId", sp.memberId);
  if (sp.status) exportParams.set("status", sp.status);

  const periodLabel = sp.from || sp.to ? `${sp.from ?? "inception"} to ${sp.to ?? "today"}` : "All time";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Asset Allocation Report</h1>
          <p className="text-sm text-muted-foreground">Per-allocation operational detail.</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/asset-acquisitions/allocations?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Asset Allocation Report" periodLabel={periodLabel} generatedBy={ctx.name} />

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
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground/80">Status</label>
                <Select name="status" defaultValue={sp.status ?? ""} className="h-9 w-40 text-sm">
                  <option value="">All</option>
                  <option value="ACTIVE">Active</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </Select>
              </div>
              <Button variant="outline" type="submit">
                Apply
              </Button>
              <Link href="/reports/asset-acquisitions/allocations">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Selling price" value={naira(report.totals.sellingPrice)} />
          <Stat label="Total payable" value={naira(report.totals.totalPayable)} />
          <Stat label="Outstanding" value={naira(report.totals.outstandingBalance)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Allocations</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Asset / unit</TH>
                <TH>Owner(s)</TH>
                <TH>Allocated</TH>
                <TH>Selling price</TH>
                <TH>Total payable</TH>
                <TH>Outstanding</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {report.items.map((r) => (
                <TR key={r.allocationId}>
                  <TD>
                    <Link href={`/asset-allocations/${r.allocationId}`} className="underline">
                      {r.assetTitle} — {r.unitLabel}
                    </Link>
                  </TD>
                  <TD>{r.ownerNames.join(", ")}</TD>
                  <TD>{fmtDate(r.allocatedAt)}</TD>
                  <TD>{naira(r.sellingPrice)}</TD>
                  <TD>{r.totalPayable != null ? naira(r.totalPayable) : "—"}</TD>
                  <TD>{r.outstandingBalance != null ? naira(r.outstandingBalance) : "—"}</TD>
                  <TD>
                    <StatusBadge status={r.status} />
                  </TD>
                </TR>
              ))}
              {report.items.length === 0 && (
                <TR>
                  <TD colSpan={7} className="py-6 text-center text-muted-foreground">
                    No allocations match this filter.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD colSpan={3}>Total</TD>
                <TD>{naira(report.totals.sellingPrice)}</TD>
                <TD>{naira(report.totals.totalPayable)}</TD>
                <TD>{naira(report.totals.outstandingBalance)}</TD>
                <TD></TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
        <div className="no-print">
          <PaginationControls page={report.page} totalPages={report.totalPages} total={report.total} searchParams={{ from: sp.from, to: sp.to, memberId: sp.memberId, status: sp.status }} />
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
