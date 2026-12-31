import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { listDeclarations } from "@/lib/services/dividends";
import { reconciliation } from "@/lib/services/dividendPayments";
import { getCachedSettings } from "@/lib/services/settings";
import { can } from "@/lib/auth/permissions";
import { naira } from "@/lib/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DividendDeclarationForm } from "@/components/forms/dividend-declaration-form";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function DividendsPage() {
  const ctx = await requirePage("dividend.view");
  const [declarations, settings] = await Promise.all([listDeclarations(ctx), getCachedSettings(ctx)]);

  const approved = declarations.filter((d) => d.status === "APPROVED");
  const recons = await Promise.all(approved.map((d) => reconciliation(ctx, d.id)));
  const totals = recons.reduce(
    (acc, r) => ({
      declared: acc.declared + r.declared,
      paid: acc.paid + r.paid,
      outstanding: acc.outstanding + r.outstanding,
      missingBankDetails: acc.missingBankDetails + r.missingBankDetails,
      unclaimed: acc.unclaimed + r.unclaimed,
      disputed: acc.disputed + r.disputed,
    }),
    { declared: 0, paid: 0, outstanding: 0, missingBankDetails: 0, unclaimed: 0, disputed: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Dividends</h1>
          <p className="text-sm text-muted-foreground">
            Surplus appropriation and per-member dividend declarations, one per financial year.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download via a route handler, not a page; the lint rule's route scan mistakes it for one because of the sibling dividends/[id] route */}
          <a href="/api/exports/dividends">
            <Button variant="outline" size="sm">
              Export XLSX
            </Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
          {can(ctx.role, "dividend.manage") && (
            <Link href="/dividends/scenarios">
              <Button variant="outline" size="sm">
                Allocation scenarios
              </Button>
            </Link>
          )}
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Dividends"
          periodLabel="All declarations"
          generatedBy={ctx.name}
        />
      </div>

      {can(ctx.role, "dividend.manage") && (
        <div className="no-print">
          <DividendDeclarationForm existingYears={declarations.map((d) => d.year)} />
        </div>
      )}

      <div className="print-area space-y-4">
        {approved.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Across all approved declarations</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <p className="text-xs text-muted-foreground">Declared</p>
                <p className="text-lg font-semibold">{naira(totals.declared)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Paid</p>
                <p className="text-lg font-semibold">{naira(totals.paid)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Outstanding</p>
                <p className="text-lg font-semibold">{naira(totals.outstanding)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Missing bank details</p>
                <p className="text-lg font-semibold">{naira(totals.missingBankDetails)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Unclaimed</p>
                <p className="text-lg font-semibold">{naira(totals.unclaimed)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Disputed</p>
                <p className="text-lg font-semibold">{naira(totals.disputed)}</p>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Year</TH>
                <TH>Declared surplus</TH>
                <TH>Dividend (50% default)</TH>
                <TH>Members</TH>
                <TH>Method</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {declarations.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Link href={`/dividends/${d.id}`} className="text-primary underline">
                      {d.year}
                    </Link>
                  </TD>
                  <TD>{naira(d.declaredSurplus)}</TD>
                  <TD>{naira(d.dividendAmount)}</TD>
                  <TD>{d._count.allocations}</TD>
                  <TD>
                    <Badge tone="blue">
                      {d.distributionMethod === "AUTOMATIC_BANK"
                        ? "Automatic Bank Payment"
                        : "Member Claim-Based"}
                    </Badge>
                  </TD>
                  <TD>
                    <StatusBadge status={d.status} />
                  </TD>
                </TR>
              ))}
              {declarations.length === 0 && (
                <TR>
                  <TD colSpan={6} className="py-8 text-center text-muted-foreground">
                    No dividend declarations yet.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
