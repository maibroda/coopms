import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getAssetSummaryReport } from "@/lib/services/assetReports";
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

export default async function AssetSummaryReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; category?: string; status?: string; page?: string }>;
}) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const page = parsePage(sp.page);

  const [report, settings] = await Promise.all([
    getAssetSummaryReport(ctx, {
      from: sp.from,
      to: sp.to,
      category: sp.category,
      status: sp.status,
      page,
      pageSize: DEFAULT_PAGE_SIZE,
    }),
    getCachedSettings(ctx),
  ]);

  const exportParams = new URLSearchParams();
  if (sp.from) exportParams.set("from", sp.from);
  if (sp.to) exportParams.set("to", sp.to);
  if (sp.category) exportParams.set("category", sp.category);
  if (sp.status) exportParams.set("status", sp.status);

  const periodLabel = sp.from || sp.to ? `${sp.from ?? "inception"} to ${sp.to ?? "today"}` : "All time";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Asset Summary Report</h1>
          <p className="text-sm text-muted-foreground">Per-acquisition rollup across its units and allocations.</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/asset-acquisitions/summary?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Asset Summary Report" periodLabel={periodLabel} generatedBy={ctx.name} />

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
                <label className="text-xs font-medium text-foreground/80">Category</label>
                <Select name="category" defaultValue={sp.category ?? ""} className="h-9 w-48 text-sm">
                  <option value="">All</option>
                  <option value="LANDED_PROPERTY">Landed property</option>
                  <option value="RESIDENTIAL_BUILDING">Residential building</option>
                  <option value="COMMERCIAL_PROPERTY">Commercial property</option>
                  <option value="APARTMENT">Apartment</option>
                  <option value="VEHICLE">Vehicle</option>
                  <option value="OTHER">Other</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-foreground/80">Status</label>
                <Select name="status" defaultValue={sp.status ?? ""} className="h-9 w-40 text-sm">
                  <option value="">All</option>
                  <option value="DRAFT">Draft</option>
                  <option value="PENDING_APPROVAL">Pending approval</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                </Select>
              </div>
              <Button variant="outline" type="submit">
                Apply
              </Button>
              <Link href="/reports/asset-acquisitions/summary">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Acquisition cost" value={naira(report.totals.acquisitionCost)} />
          <Stat label="Selling price" value={naira(report.totals.sellingPrice)} />
          <Stat label="Total collected" value={naira(report.totals.totalCollected)} />
          <Stat label="Total outstanding" value={naira(report.totals.totalOutstanding)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Per-asset detail</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Asset</TH>
                <TH>Category</TH>
                <TH>Acquired</TH>
                <TH>Units (allocated/available)</TH>
                <TH>Selling price</TH>
                <TH>Collected</TH>
                <TH>Outstanding</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {report.items.map((r) => (
                <TR key={r.assetId}>
                  <TD>
                    <Link href={`/asset-acquisitions/${r.assetId}`} className="underline">
                      {r.title}
                    </Link>
                  </TD>
                  <TD>{r.category}</TD>
                  <TD>{fmtDate(r.acquisitionDate)}</TD>
                  <TD>
                    {r.unitsAllocated}/{r.totalUnits} ({r.unitsAvailable} available)
                  </TD>
                  <TD>{naira(r.sellingPrice)}</TD>
                  <TD>{naira(r.totalCollected)}</TD>
                  <TD>{naira(r.totalOutstanding)}</TD>
                  <TD>
                    <StatusBadge status={r.status} />
                  </TD>
                </TR>
              ))}
              {report.items.length === 0 && (
                <TR>
                  <TD colSpan={8} className="py-6 text-center text-muted-foreground">
                    No assets match this filter.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD colSpan={4}>Total</TD>
                <TD>{naira(report.totals.sellingPrice)}</TD>
                <TD>{naira(report.totals.totalCollected)}</TD>
                <TD>{naira(report.totals.totalOutstanding)}</TD>
                <TD></TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
        <div className="no-print">
          <PaginationControls page={report.page} totalPages={report.totalPages} total={report.total} searchParams={{ from: sp.from, to: sp.to, category: sp.category, status: sp.status }} />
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
