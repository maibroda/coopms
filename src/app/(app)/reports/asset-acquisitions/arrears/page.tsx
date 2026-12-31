import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getAssetArrears } from "@/lib/services/assetPayments";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function AssetArrearsReportPage() {
  const ctx = await requirePage("reports.view");
  const [rows, settings] = await Promise.all([getAssetArrears(ctx), getCachedSettings(ctx)]);

  const totalOverdue = rows.reduce((s, r) => s + r.overdueAmount, 0);
  const totalOutstanding = rows.reduce((s, r) => s + r.outstandingBalance, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Default &amp; Arrears Report</h1>
          <p className="text-sm text-muted-foreground">
            Live snapshot of allocations overdue past their grace period, as at now — never a stored status, always computed fresh.
          </p>
        </div>
        <div className="flex gap-2">
          <a href="/api/exports/reports/asset-acquisitions/arrears">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Default & Arrears Report" periodLabel="As at now" generatedBy={ctx.name} />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Allocations in arrears" value={String(rows.length)} />
          <Stat label="Overdue amount" value={naira(totalOverdue)} />
          <Stat label="Outstanding balance (overdue allocations)" value={naira(totalOutstanding)} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Overdue allocations</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Asset / unit</TH>
                <TH>Owner(s)</TH>
                <TH>Oldest overdue due date</TH>
                <TH>Days overdue</TH>
                <TH>Overdue amount</TH>
                <TH>Outstanding balance</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.allocationId}>
                  <TD>
                    <Link href={`/asset-allocations/${r.allocationId}`} className="underline">
                      {r.assetTitle} — {r.unitLabel}
                    </Link>
                  </TD>
                  <TD>{r.ownerNames.join(", ")}</TD>
                  <TD>{fmtDate(r.oldestOverdueDueDate)}</TD>
                  <TD>{r.daysOverdue}</TD>
                  <TD>{naira(r.overdueAmount)}</TD>
                  <TD>{naira(r.outstandingBalance)}</TD>
                </TR>
              ))}
              {rows.length === 0 && (
                <TR>
                  <TD colSpan={6} className="py-6 text-center text-muted-foreground">
                    No allocations are currently in arrears.
                  </TD>
                </TR>
              )}
            </TBody>
            <TFoot>
              <TR>
                <TD colSpan={4}>Total</TD>
                <TD>{naira(totalOverdue)}</TD>
                <TD>{naira(totalOutstanding)}</TD>
              </TR>
            </TFoot>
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
