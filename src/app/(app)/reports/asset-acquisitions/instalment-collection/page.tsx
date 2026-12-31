import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getInstalmentCollectionReport } from "@/lib/services/assetReports";
import { listMembers } from "@/lib/services/members";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { DEFAULT_PAGE_SIZE, parsePage } from "@/lib/pagination";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function InstalmentCollectionReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; memberId?: string; page?: string }>;
}) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const page = parsePage(sp.page);

  const [report, members, settings] = await Promise.all([
    getInstalmentCollectionReport(ctx, { from: sp.from, to: sp.to, memberId: sp.memberId, page, pageSize: DEFAULT_PAGE_SIZE }),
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
          <h1 className="text-xl font-semibold">Instalment Collection Report</h1>
          <p className="text-sm text-muted-foreground">Every payment collected in the selected window.</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/asset-acquisitions/instalment-collection?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Instalment Collection Report" periodLabel={periodLabel} generatedBy={ctx.name} />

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
              <Link href="/reports/asset-acquisitions/instalment-collection">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Amount collected" value={naira(report.totals.amount)} />
          <Stat label="Principal" value={naira(report.totals.principal)} />
          <Stat label="Interest" value={naira(report.totals.interest)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Date paid</TH>
                <TH>Asset / unit</TH>
                <TH>Owner(s)</TH>
                <TH>Amount</TH>
                <TH>Principal</TH>
                <TH>Interest</TH>
                <TH>Channel</TH>
                <TH>Destination</TH>
              </TR>
            </THead>
            <TBody>
              {report.items.map((r) => (
                <TR key={r.paymentId}>
                  <TD>{fmtDate(r.paidOn)}</TD>
                  <TD>
                    {r.assetTitle} — {r.unitLabel}
                  </TD>
                  <TD>{r.ownerNames.join(", ")}</TD>
                  <TD>{naira(r.amount)}</TD>
                  <TD>{naira(r.principal)}</TD>
                  <TD>{naira(r.interest)}</TD>
                  <TD>{r.channel}</TD>
                  <TD>{r.destinationAccountName}</TD>
                </TR>
              ))}
              {report.items.length === 0 && (
                <TR>
                  <TD colSpan={8} className="py-6 text-center text-muted-foreground">
                    No payments match this filter.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD colSpan={3}>Total</TD>
                <TD>{naira(report.totals.amount)}</TD>
                <TD>{naira(report.totals.principal)}</TD>
                <TD>{naira(report.totals.interest)}</TD>
                <TD colSpan={2}></TD>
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
