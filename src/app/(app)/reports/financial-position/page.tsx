import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getStatementOfFinancialPosition } from "@/lib/services/financials";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TFoot, TR, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";
import { YearPicker } from "@/components/year-picker";

export default async function FinancialPositionPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const [sofp, settings] = await Promise.all([getStatementOfFinancialPosition(ctx, year), getCachedSettings(ctx)]);
  const balanced = Math.abs(sofp.check) < 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Statement of Financial Position</h1>
          <p className="text-sm text-muted-foreground">Assets, Equities and Liabilities as at December 31, {year}.</p>
        </div>
        <div className="flex items-center gap-2">
          <YearPicker year={year} basePath="/reports/financial-position" />
          <Link href={`/reports/year-end-close?year=${year}`}>
            <Button variant="outline">Enter year-end figures</Button>
          </Link>
          <Link href="/reports/fixed-assets">
            <Button variant="outline">Manage fixed assets</Button>
          </Link>
          <a href={`/api/exports/reports/financial-position?year=${year}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Statement of Financial Position"
          periodLabel={`As at December 31, ${year}`}
          generatedBy={ctx.name}
        />

        <Card>
          <CardHeader>
            <CardTitle>Assets</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Loan to members — normal</TD>
                <TD>{naira(sofp.assets.loanToMembersNormal)}</TD>
              </TR>
              <TR>
                <TD>Loan to members — other</TD>
                <TD>{naira(sofp.assets.loanToMembersOther)}</TD>
              </TR>
              <TR>
                <TD>Trade debtors</TD>
                <TD>{naira(sofp.assets.tradeDebtors)}</TD>
              </TR>
              <TR>
                <TD>Land debtors</TD>
                <TD>{naira(sofp.assets.landDebtors)}</TD>
              </TR>
              <TR>
                <TD>Fixed assets (net book value)</TD>
                <TD>{naira(sofp.assets.fixedAssetsNetBookValue)}</TD>
              </TR>
              {sofp.assets.bankBalances.map((b) => (
                <TR key={b.bankAccountId}>
                  <TD>Bank balance — {b.name}</TD>
                  <TD>{naira(b.balance)}</TD>
                </TR>
              ))}
            </TBody>
            <TFoot>
              <TR>
                <TD>TOTAL ASSETS</TD>
                <TD>{naira(sofp.assets.totalAssets)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Equities</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Members&apos; ordinary savings</TD>
                <TD>{naira(sofp.equities.membersOrdinarySavings)}</TD>
              </TR>
              <TR>
                <TD>Members&apos; special savings</TD>
                <TD>{naira(sofp.equities.membersSpecialSavings)}</TD>
              </TR>
              <TR>
                <TD>Land deposit</TD>
                <TD>{naira(sofp.equities.landDeposit)}</TD>
              </TR>
              <TR>
                <TD>Reserve fund</TD>
                <TD>{naira(sofp.equities.reserveFund)}</TD>
              </TR>
              <TR>
                <TD>Education fund</TD>
                <TD>{naira(sofp.equities.educationFund)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>TOTAL EQUITIES</TD>
                <TD>{naira(sofp.equities.totalEquities)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Liabilities</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>Provision for audit &amp; supervision fee</TD>
                <TD>{naira(sofp.liabilities.provisionForAsf)}</TD>
              </TR>
              <TR>
                <TD>Provision for dividend</TD>
                <TD>{naira(sofp.liabilities.provisionForDividend)}</TD>
              </TR>
              <TR>
                <TD>Provision for honorarium</TD>
                <TD>{naira(sofp.liabilities.provisionForHonorarium)}</TD>
              </TR>
              <TR>
                <TD>Provision for meeting expenses</TD>
                <TD>{naira(sofp.liabilities.provisionForMeetingExpenses)}</TD>
              </TR>
            </TBody>
            <TFoot>
              <TR>
                <TD>TOTAL LIABILITIES</TD>
                <TD>{naira(sofp.liabilities.totalLiabilities)}</TD>
              </TR>
              <TR>
                <TD>TOTAL EQUITIES &amp; LIABILITIES</TD>
                <TD>{naira(sofp.equities.totalEquities + sofp.liabilities.totalLiabilities)}</TD>
              </TR>
            </TFoot>
          </Table>
        </Card>

        <p className={`text-sm font-medium ${balanced ? "text-emerald-700" : "text-destructive"}`}>
          Balancing check (Assets − (Equities + Liabilities)): {naira(sofp.check)} {balanced ? "✓ balanced" : "— does not balance"}
        </p>
        {!balanced && (
          <p className="text-xs text-muted-foreground no-print">
            A non-zero check usually means the year-end close ({year}) hasn&apos;t been filled in yet, or the dividend declaration for
            {" "}
            {year} hasn&apos;t been approved yet — the provisions below only reflect an approved declaration, never a draft.
          </p>
        )}
      </div>
    </div>
  );
}
