import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getMyClaims, getMyClaim } from "@/lib/services/dividendClaims";
import { num } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { DividendClaimForm } from "@/components/forms/dividend-claim-form";

export default async function MyDividendsPage() {
  const ctx = await requirePage("self.view");
  const claims = await getMyClaims(ctx);
  const awaiting = claims.find((c) => c.status === "AWAITING_CLAIM");
  const awaitingDetail = awaiting ? await getMyClaim(ctx, awaiting.id) : null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">My Dividends</h1>
        <p className="text-sm text-muted-foreground">Your dividend claims and payment status, by declaration year.</p>
        <Link href="/me" className="text-sm text-primary underline">
          ← My statement
        </Link>
      </div>

      {awaitingDetail?.allocation && (
        <DividendClaimForm
          claimId={awaitingDetail.claim.id}
          year={awaitingDetail.claim.declaration.year}
          totalDividend={num(awaitingDetail.allocation.totalDividend)}
          defaultBankName={awaitingDetail.claim.bankName}
          defaultAccountNumber={awaitingDetail.claim.bankAccountNumber}
          defaultAccountName={awaitingDetail.claim.bankAccountName}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Claim history</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Year</TH>
              <TH>Status</TH>
              <TH>Method</TH>
              <TH>Claim reference</TH>
              <TH>Claimed</TH>
              <TH>Payment reference</TH>
            </TR>
          </THead>
          <TBody>
            {claims.map((c) => (
              <TR key={c.id}>
                <TD>{c.declaration.year}</TD>
                <TD>
                  <StatusBadge status={c.status} />
                  {c.status === "DISPUTED" && c.disputeNote && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">{c.disputeNote}</p>
                  )}
                  {c.status === "CANCELLED" && c.cancelReason && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">{c.cancelReason}</p>
                  )}
                  {c.status === "MISSING_BANK_DETAILS" && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">
                      We need your bank details — update your profile or contact the cooperative office.
                    </p>
                  )}
                  {c.status === "EXPIRED_UNCLAIMED" && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">
                      Not claimed by the deadline — contact the cooperative office.
                    </p>
                  )}
                </TD>
                <TD>{c.paymentMethod ?? "—"}</TD>
                <TD>{c.claimReference ?? "—"}</TD>
                <TD>{c.claimedAt ? fmtDate(c.claimedAt) : "—"}</TD>
                <TD>{c.paymentReference ?? "—"}</TD>
              </TR>
            ))}
            {claims.length === 0 && (
              <TR>
                <TD colSpan={6} className="py-8 text-center text-muted-foreground">
                  No dividend claims yet.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
