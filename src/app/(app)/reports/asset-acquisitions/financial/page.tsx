import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getAssetFinancialReport } from "@/lib/services/assetReports";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function AssetFinancialReportPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;

  const [report, settings] = await Promise.all([getAssetFinancialReport(ctx, { from: sp.from, to: sp.to }), getCachedSettings(ctx)]);

  const exportParams = new URLSearchParams();
  if (sp.from) exportParams.set("from", sp.from);
  if (sp.to) exportParams.set("to", sp.to);

  const periodLabel = sp.from || sp.to ? `${sp.from ?? "inception"} to ${sp.to ?? "today"}` : "All time";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Asset Financial Report</h1>
          <p className="text-sm text-muted-foreground">
            Ledger movement on this module&apos;s own property, instalment receivable and income accounts for the selected window.
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/exports/reports/asset-acquisitions/financial?${exportParams.toString()}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Asset Financial Report" periodLabel={periodLabel} generatedBy={ctx.name} />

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
              <Button variant="outline" type="submit">
                Apply
              </Button>
              <Link href="/reports/asset-acquisitions/financial">
                <Button variant="ghost" type="button">
                  Clear
                </Button>
              </Link>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
          <Stat label="Total income recognized" value={naira(report.totalIncomeRecognized)} />
          <Stat label="Net instalment receivable movement" value={naira(report.netReceivableMovement)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Account movement</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Code</TH>
                <TH>Account</TH>
                <TH>Debit</TH>
                <TH>Credit</TH>
                <TH>Net</TH>
              </TR>
            </THead>
            <TBody>
              {report.lines.map((l) => (
                <TR key={l.code}>
                  <TD>{l.code}</TD>
                  <TD>{l.name}</TD>
                  <TD>{naira(l.debit)}</TD>
                  <TD>{naira(l.credit)}</TD>
                  <TD>{naira(l.net)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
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
