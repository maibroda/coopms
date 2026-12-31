import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { listSalesPaginated } from "@/lib/services/sales";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { periodName } from "@/lib/dates";
import { parsePage, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { SaleRowActions } from "@/components/forms/sale-row-actions";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requirePage("sale.view");
  const { page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const [result, settings] = await Promise.all([
    listSalesPaginated(ctx, { page, pageSize: DEFAULT_PAGE_SIZE }),
    getCachedSettings(ctx),
  ]);
  const sales = result.items;
  const canManage = can(ctx.role, "sale.manage");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">Product Sales</h1>
            {settings.productSalesOpen ? <Badge tone="green">Open</Badge> : <Badge tone="gray">Closed</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {result.total} purchase(s) on installment — settled outside the payroll deduction schedule.
          </p>
        </div>
        <div className="flex gap-2">
          <a href="/api/exports/sales">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
          {canManage && (
            <Link href="/sales/new">
              <Button>New purchase</Button>
            </Link>
          )}
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Product Sales"
          periodLabel={`Page ${result.page} of ${result.totalPages} — full list via Export XLSX`}
          generatedBy={ctx.name}
        />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>Item</TH>
                <TH>Category</TH>
                <TH>Cost</TH>
                <TH>Start</TH>
                <TH>Monthly</TH>
                <TH>Outstanding</TH>
                <TH>Status</TH>
                {canManage && <TH className="no-print">Actions</TH>}
              </TR>
            </THead>
            <TBody>
              {sales.map((s) => (
                <TR key={s.id}>
                  <TD>
                    <Link href={`/members/${s.memberId}`} className="text-primary underline">
                      {s.member.fullName}
                    </Link>
                  </TD>
                  <TD>{s.itemName}</TD>
                  <TD>{s.category}</TD>
                  <TD>{naira(s.cost)}</TD>
                  <TD>{periodName(s.startMonth)}</TD>
                  <TD>{naira(s.monthlyDeduction)}</TD>
                  <TD>{naira(s.outstandingBalance)}</TD>
                  <TD>
                    <StatusBadge status={s.status} />
                  </TD>
                  {canManage && (
                    <TD className="no-print">
                      <SaleRowActions saleId={s.id} memberId={s.memberId} status={s.status} />
                    </TD>
                  )}
                </TR>
              ))}
              {sales.length === 0 && (
                <TR>
                  <TD colSpan={canManage ? 9 : 8} className="py-8 text-center text-muted-foreground">
                    No product purchases on record.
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
