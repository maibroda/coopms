import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getTrialBalance } from "@/lib/services/financials";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";
import { YearPicker } from "@/components/year-picker";

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const [tb, settings] = await Promise.all([getTrialBalance(ctx, year), getCachedSettings(ctx)]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Trial Balance</h1>
          <p className="text-sm text-muted-foreground">
            A re-assembly of the same figures the other statements use, in HALOGEN&apos;s own debit/credit format — not an
            independent general ledger, since coopms doesn&apos;t have one.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <YearPicker year={year} basePath="/reports/trial-balance" />
          <Link href={`/reports/year-end-close?year=${year}`}>
            <Button variant="outline">Enter year-end figures</Button>
          </Link>
          <a href={`/api/exports/reports/trial-balance?year=${year}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Trial Balance"
          periodLabel={`As at December 31, ${year}`}
          generatedBy={ctx.name}
        />
        <Card>
          <CardHeader>
            <CardTitle>Trial Balance as at December 31, {year}</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Particulars</TH>
                <TH>Debit</TH>
                <TH>Credit</TH>
              </TR>
            </THead>
            <TBody>
              {tb.lines.map((l, i) => (
                <TR key={i}>
                  <TD>{l.label}</TD>
                  <TD>{l.debit ? naira(l.debit) : "—"}</TD>
                  <TD>{l.credit ? naira(l.credit) : "—"}</TD>
                </TR>
              ))}
            </TBody>
            <TFoot>
              <TR>
                <TD>Total</TD>
                <TD>{naira(tb.totalDebit)}</TD>
                <TD>{naira(tb.totalCredit)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
        <p className="text-xs text-muted-foreground no-print">
          Debit/credit difference: {naira(tb.debitCreditDifference)} — not expected to be zero (see note in financials.ts); the
          Statement of Financial Position&apos;s own balancing check is the real identity to rely on.
        </p>
      </div>
    </div>
  );
}
