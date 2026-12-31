import { requirePage } from "@/lib/auth/session";
import { getComparativeAnalysis, type ComparativeMovement } from "@/lib/services/financials";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";
import { YearPicker } from "@/components/year-picker";

function cell(v: number | null): string {
  return v == null ? "—" : naira(v);
}

function pctCell(v: number | null): string {
  return v == null ? "—" : `${v.toFixed(2)}%`;
}

function MovementTable({ title, thisYear, lastYear, year }: { title: string; thisYear: ComparativeMovement; lastYear: ComparativeMovement; year: number }) {
  const rows: { label: string; key: keyof ComparativeMovement }[] = [
    { label: "Balance to begin", key: "balanceToBegin" },
    { label: "During the year", key: "duringYear" },
    { label: "Less withdrawal / refund", key: "lessWithdrawalOrRefund" },
    { label: "Balance to end", key: "balanceToEnd" },
    { label: "Increase (decrease) over last year", key: "increaseDecrease" },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <Table>
        <THead>
          <TR>
            <TH>Particulars</TH>
            <TH>{year}</TH>
            <TH>{year - 1}</TH>
            <TH>% change</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.key}>
              <TD>{r.label}</TD>
              <TD>{cell(thisYear[r.key])}</TD>
              <TD>{cell(lastYear[r.key])}</TD>
              <TD>{r.key === "increaseDecrease" ? pctCell(thisYear.percentChange) : "—"}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

export default async function ComparativeAnalysisPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const [comparative, settings] = await Promise.all([getComparativeAnalysis(ctx, year), getCachedSettings(ctx)]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Comparative Analysis of Members&apos; Statements</h1>
          <p className="text-sm text-muted-foreground">
            Ordinary Savings and Loans only — coopms has no Shares or Investments data to compare, and neither does HALOGEN&apos;s own
            real template, so those sections are omitted rather than fabricated.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <YearPicker year={year} basePath="/reports/comparative-analysis" />
          <a href={`/api/exports/reports/comparative-analysis?year=${year}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Comparative Analysis of Members' Statements"
          periodLabel={`${year} vs ${year - 1}`}
          generatedBy={ctx.name}
        />

        <MovementTable title="Ordinary Savings" thisYear={comparative.savings.thisYear} lastYear={comparative.savings.lastYear} year={year} />
        <MovementTable title="Loans" thisYear={comparative.loans.thisYear} lastYear={comparative.loans.lastYear} year={year} />

        <Card>
          <CardHeader>
            <CardTitle>Comparative Financial Ratios ({year})</CardTitle>
          </CardHeader>
          <Table>
            <TBody>
              <TR>
                <TD>% of Expenses to Trading sales</TD>
                <TD>{pctCell(comparative.ratios.expenseToTradingSales)}</TD>
              </TR>
              <TR>
                <TD>% of Net Surplus to Trading sales</TD>
                <TD>{pctCell(comparative.ratios.surplusToTradingSales)}</TD>
              </TR>
              <TR>
                <TD>% of Loan Refund to Loan granted</TD>
                <TD>{pctCell(comparative.ratios.loanRefundToLoanGranted)}</TD>
              </TR>
              <TR>
                <TD>% of Expenses to Net Surplus</TD>
                <TD>{pctCell(comparative.ratios.expenseToSurplus)}</TD>
              </TR>
            </TBody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
