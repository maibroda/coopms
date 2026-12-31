import { requirePage } from "@/lib/auth/session";
import { getCashFlowStatement } from "@/lib/services/financials";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TFoot, TR, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";
import { YearPicker } from "@/components/year-picker";

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const [cf, settings] = await Promise.all([getCashFlowStatement(ctx, year), getCachedSettings(ctx)]);
  const balanced = cf.check != null && Math.abs(cf.check) < 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Cash Flow Statement</h1>
          <p className="text-sm text-muted-foreground">Operating, investing and financing activities for the year ended December 31, {year}.</p>
        </div>
        <div className="flex items-center gap-2">
          <YearPicker year={year} basePath="/reports/cash-flow" />
          <a href={`/api/exports/reports/cash-flow?year=${year}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Cash Flow Statement"
          periodLabel={`Year ended December 31, ${year}`}
          generatedBy={ctx.name}
        />

        <Card>
          <CardHeader>
            <CardTitle>Operating activities</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Surplus / (deficit) for the year</TD>
                <TD>{naira(cf.operating.surplusOrDeficit)}</TD>
              </TR>
              <TR>
                <TD>Add back: depreciation</TD>
                <TD>{naira(cf.operating.depreciationAddBack)}</TD>
              </TR>
              <TR>
                <TD>(Increase) / decrease in loans to members</TD>
                <TD>{naira(-cf.operating.increaseInLoansToMembers)}</TD>
              </TR>
              <TR>
                <TD>(Increase) / decrease in trade debtors</TD>
                <TD>{naira(-cf.operating.increaseInTradeDebtors)}</TD>
              </TR>
              <TR>
                <TD>(Increase) / decrease in land debtors</TD>
                <TD>{naira(-cf.operating.increaseInLandDebtors)}</TD>
              </TR>
              <TR>
                <TD>Increase / (decrease) in members&apos; ordinary savings</TD>
                <TD>{naira(cf.operating.increaseInMembersOrdinarySavings)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>NET CASH FROM OPERATING ACTIVITIES</TD>
                <TD>{naira(cf.operating.netCashFromOperating)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Investing activities</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Acquisition of fixed assets</TD>
                <TD>{naira(cf.investing.fixedAssetAcquisitions)}</TD>
              </TR>
              <TR>
                <TD>Proceeds from disposal of fixed assets</TD>
                <TD>{naira(cf.investing.fixedAssetDisposalProceeds)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>NET CASH FROM INVESTING ACTIVITIES</TD>
                <TD>{naira(cf.investing.netCashFromInvesting)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Financing activities</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Dividends paid</TD>
                <TD>{naira(cf.financing.dividendsPaid)}</TD>
              </TR>
              <TR>
                <TD>Increase / (decrease) in members&apos; special savings</TD>
                <TD>{naira(cf.financing.increaseInMembersSpecialSavings)}</TD>
              </TR>
              <TR>
                <TD>Increase / (decrease) in land deposit</TD>
                <TD>{naira(cf.financing.increaseInLandDeposit)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>NET CASH FROM FINANCING ACTIVITIES</TD>
                <TD>{naira(cf.financing.netCashFromFinancing)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <Card>
          <Table>
            <TBody>
              <TR>
                <TD>NET INCREASE / (DECREASE) IN CASH</TD>
                <TD>{naira(cf.netIncreaseInCash)}</TD>
              </TR>
              <TR>
                <TD>Cash at start of year</TD>
                <TD>{cf.cashAtStart != null ? naira(cf.cashAtStart) : "Not recorded"}</TD>
              </TR>
              <TR>
                <TD>Cash at end of year</TD>
                <TD>{naira(cf.cashAtEnd)}</TD>
              </TR>
            </TBody>
          </Table>
        </Card>

        {cf.check != null ? (
          <p className={`text-sm font-medium ${balanced ? "text-emerald-700" : "text-destructive"}`}>
            Balancing check (Cash at end − Cash at start − Net increase in cash): {naira(cf.check)} {balanced ? "✓ balanced" : "— does not balance"}
          </p>
        ) : (
          <p className="text-sm font-medium text-muted-foreground">
            Opening bank balance not recorded for {year - 1} — enter it via Year-End Close to see the balancing check.
          </p>
        )}
        {cf.check != null && !balanced && (
          <p className="text-xs text-muted-foreground no-print">
            A non-zero check usually means this year&apos;s or last year&apos;s closing figures haven&apos;t been fully entered yet.
          </p>
        )}
      </div>
    </div>
  );
}
