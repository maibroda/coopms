import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { listLoansPaginated } from "@/lib/services/loans";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { periodName } from "@/lib/dates";
import { parsePage, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { LoanRowActions } from "@/components/forms/loan-row-actions";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function LoansPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requirePage("loan.view");
  const { page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const [result, settings] = await Promise.all([
    listLoansPaginated(ctx, { page, pageSize: DEFAULT_PAGE_SIZE }),
    getCachedSettings(ctx),
  ]);
  const loans = result.items;
  const canManage = can(ctx.role, "loan.manage");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Loans</h1>
          <p className="text-sm text-muted-foreground">{result.total} loan(s)</p>
        </div>
        <div className="flex gap-2">
          <a href="/api/exports/loans">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
          {canManage && (
            <Link href="/loans/new">
              <Button>New loan</Button>
            </Link>
          )}
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Loans"
          periodLabel={`Page ${result.page} of ${result.totalPages} — full list via Export XLSX`}
          generatedBy={ctx.name}
        />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>Amount</TH>
                <TH>Rate</TH>
                <TH>Type</TH>
                <TH>Start</TH>
                <TH>Monthly</TH>
                <TH>Outstanding</TH>
                <TH>Status</TH>
                {canManage && <TH className="no-print">Actions</TH>}
              </TR>
            </THead>
            <TBody>
              {loans.map((l) => (
                <TR key={l.id} id={l.id}>
                  <TD>
                    <Link href={`/members/${l.memberId}`} className="text-primary underline">
                      {l.member.fullName}
                    </Link>
                  </TD>
                  <TD>{naira(l.loanAmount)}</TD>
                  <TD>{Number(l.interestRate)}%</TD>
                  <TD>{l.repaymentType}</TD>
                  <TD>{periodName(l.startMonth)}</TD>
                  <TD>{naira(l.monthlyRepayment)}</TD>
                  <TD>{naira(l.outstandingBalance)}</TD>
                  <TD>
                    <StatusBadge status={l.suspendedUntil ? "SUSPENDED" : l.status} />
                  </TD>
                  {canManage && (
                    <TD className="no-print">
                      <LoanRowActions
                        loanId={l.id}
                        memberId={l.memberId}
                        suspended={!!l.suspendedUntil}
                        status={l.status}
                        isAdmin={ctx.role === "ADMIN"}
                        current={{
                          loanAmount: Number(l.loanAmount),
                          interestRate: Number(l.interestRate),
                          durationMonths: l.durationMonths,
                          repaymentType: l.repaymentType,
                          startMonth: l.startMonth.toISOString().slice(0, 7),
                        }}
                      />
                    </TD>
                  )}
                </TR>
              ))}
              {loans.length === 0 && (
                <TR>
                  <TD colSpan={canManage ? 9 : 8} className="py-8 text-center text-muted-foreground">
                    No loans on record.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
          <div className="no-print">
            <PaginationControls
              page={result.page}
              totalPages={result.totalPages}
              total={result.total}
              searchParams={{}}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
