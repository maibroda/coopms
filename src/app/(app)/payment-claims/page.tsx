import { requirePage } from "@/lib/auth/session";
import { listPaymentClaims } from "@/lib/services/paymentClaims";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function PaymentClaimsPage() {
  const ctx = await requirePage("payments.manage");
  const [claims, settings] = await Promise.all([listPaymentClaims(ctx, { take: 200 }), getCachedSettings(ctx)]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Payment Claims</h1>
          <p className="text-sm text-muted-foreground">
            Every direct bank payment a member has ever reported, any status — pending claims are handled on{" "}
            <a href="/approvals" className="text-primary underline">
              Approvals
            </a>
            . Most recent 200 shown; the export covers up to 10,000.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/api/exports/payment-claims">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Payment Claims"
          periodLabel="Most recent 200 entries"
          generatedBy={ctx.name}
        />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>For</TH>
                <TH>Amount</TH>
                <TH>Paid on</TH>
                <TH>Reference</TH>
                <TH>Submitted</TH>
                <TH>Status</TH>
                <TH>Reviewed by</TH>
                <TH>Rejection reason</TH>
              </TR>
            </THead>
            <TBody>
              {claims.map((c) => (
                <TR key={c.id}>
                  <TD>{c.member.fullName}</TD>
                  <TD>{c.target === "LOAN" ? `Loan (${naira(c.loan?.loanAmount ?? 0)})` : "Savings"}</TD>
                  <TD>{naira(c.amount)}</TD>
                  <TD>{fmtDate(c.paidOn)}</TD>
                  <TD>{c.reference}</TD>
                  <TD>{fmtDate(c.submittedAt)}</TD>
                  <TD>
                    <StatusBadge status={c.status} />
                  </TD>
                  <TD>{c.reviewerName ?? "—"}</TD>
                  <TD className="text-xs text-muted-foreground">{c.rejectionReason ?? ""}</TD>
                </TR>
              ))}
              {claims.length === 0 && (
                <TR>
                  <TD colSpan={9} className="py-8 text-center text-muted-foreground">
                    No payment claims recorded yet.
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
