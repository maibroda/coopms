import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getProfitOrLoss, getTradingAccount } from "@/lib/services/financials";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TFoot, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";
import { YearPicker } from "@/components/year-picker";

export default async function ProfitAndLossPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const [trading, pl, settings] = await Promise.all([getTradingAccount(ctx, year), getProfitOrLoss(ctx, year), getCachedSettings(ctx)]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Statement of Profit or Loss</h1>
          <p className="text-sm text-muted-foreground">Trading Account feeds the Statement of Profit or Loss for the year.</p>
        </div>
        <div className="flex items-center gap-2">
          <YearPicker year={year} basePath="/reports/profit-and-loss" />
          <Link href={`/reports/year-end-close?year=${year}`}>
            <Button variant="outline">Enter year-end figures</Button>
          </Link>
          <a href={`/api/exports/reports/profit-and-loss?year=${year}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          {can(ctx.role, "dividend.manage") && (
            <Link href="/dividends">
              <Button variant="success">Declare {naira(pl.surplusOrDeficit)} as this year&apos;s surplus →</Button>
            </Link>
          )}
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Statement of Profit or Loss"
          periodLabel={`For the year ended December 31, ${year}`}
          generatedBy={ctx.name}
        />

        <Card>
          <CardHeader>
            <CardTitle>Trading Account</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Sales of commodities</TD>
                <TD>{naira(trading.salesOfCommodities)}</TD>
              </TR>
              <TR>
                <TD>Purchases of commodities (COGAFS)</TD>
                <TD>{naira(trading.purchasesOfCommodities)}</TD>
              </TR>
              <TR>
                <TD>Less: closing stock</TD>
                <TD>{naira(trading.closingStock)}</TD>
              </TR>
              <TR>
                <TD>Cost of sales</TD>
                <TD>{naira(trading.costOfSales)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>Trading surplus (transfer to consumer operations)</TD>
                <TD>{naira(trading.tradingSurplus)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Statement of Profit or Loss</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH colSpan={2}>Income</TH>
              </TR>
            </THead>
            <TBody>
              <TR>
                <TD>Trading surplus</TD>
                <TD>{naira(pl.tradingSurplus)}</TD>
              </TR>
              <TR>
                <TD>Interest on loans — normal</TD>
                <TD>{naira(pl.interestOnLoansNormal)}</TD>
              </TR>
              <TR>
                <TD>Interest on loans — land</TD>
                <TD>{naira(pl.interestOnLoansLand)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>TOTAL INCOME</TD>
                <TD>{naira(pl.totalIncome)}</TD>
              </TR>
            </TFoot>
            <THead>
              <TR>
                <TH colSpan={2}>Expenses</TH>
              </TR>
            </THead>
            <TBody>
              {pl.expenses.map((e, i) => (
                <TR key={i}>
                  <TD>{e.label}</TD>
                  <TD>{naira(e.amount)}</TD>
                </TR>
              ))}
              <TR>
                <TD>Audit &amp; supervision fee (1% of total income)</TD>
                <TD>{naira(pl.auditSupervisionFee)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>TOTAL EXPENSES</TD>
                <TD>{naira(pl.totalExpenses)}</TD>
              </TR>
              <TR className="font-semibold">
                <TD>SURPLUS OR DEFICIT</TD>
                <TD>{naira(pl.surplusOrDeficit)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>
      </div>
    </div>
  );
}
