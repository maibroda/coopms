import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { getDeclaration } from "@/lib/services/dividends";
import { listClaims, reconciliation } from "@/lib/services/dividendPayments";
import { can } from "@/lib/auth/permissions";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { parsePage, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PaginationControls } from "@/components/pagination-controls";
import { ClaimRowActions, ProcessRemindersButton, ExtendDeadlineButton } from "@/components/forms/dividend-claim-actions";
import type { DividendClaimStatus } from "@prisma/client";

export default async function DividendClaimsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; status?: string }>;
}) {
  const ctx = await requirePage("dividend.view");
  const { id } = await params;
  const { page: pageParam, status } = await searchParams;
  const page = parsePage(pageParam);

  const [declaration, result, recon] = await Promise.all([
    getDeclaration(ctx, id),
    listClaims(ctx, id, { page, pageSize: DEFAULT_PAGE_SIZE, status: status as DividendClaimStatus | undefined }),
    reconciliation(ctx, id),
  ]);

  const canManage = can(ctx.role, "dividend.manage");
  const canProcess = can(ctx.role, "payments.manage");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">{declaration.year} dividend claims &amp; payments</h1>
          <p className="text-sm text-muted-foreground">
            {declaration.distributionMethod === "AUTOMATIC_BANK" ? "Automatic Bank Payment" : "Member Claim-Based"}
            {" · "}
            {declaration.claimDeadline ? <>Claim deadline {fmtDate(declaration.claimDeadline)}</> : "No claim deadline set."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/dividends/${id}`} className="text-sm text-primary underline">
            ← Declaration
          </Link>
          <a href={`/api/exports/dividends/${id}/claims`}>
            <Button variant="outline" size="sm">
              Export XLSX
            </Button>
          </a>
          {declaration.distributionMethod === "AUTOMATIC_BANK" && (
            <a href={`/api/exports/dividends/${id}/claims?status=PENDING_VERIFICATION,APPROVED_FOR_PAYMENT`}>
              <Button variant="outline" size="sm">
                Export payment batch
              </Button>
            </a>
          )}
          {canManage && declaration.claimDeadline && <ProcessRemindersButton declarationId={id} />}
          {canManage && ctx.role === "ADMIN" && declaration.distributionMethod === "CLAIM_BASED" && declaration.claimDeadline && (
            <ExtendDeadlineButton declarationId={id} />
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Reconciliation</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Declared</p>
            <p className="text-lg font-semibold">{naira(recon.declared)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Paid</p>
            <p className="text-lg font-semibold">{naira(recon.paid)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Reinvested</p>
            <p className="text-lg font-semibold">{naira(recon.reinvested)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Expired → savings</p>
            <p className="text-lg font-semibold">{naira(recon.expiredReinvested)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Outstanding</p>
            <p className="text-lg font-semibold">{naira(recon.outstanding)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Disputed</p>
            <p className="text-lg font-semibold">{naira(recon.disputed)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Cancelled</p>
            <p className="text-lg font-semibold">{naira(recon.cancelled)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Missing bank details</p>
            <p className="text-lg font-semibold">{naira(recon.missingBankDetails)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Unclaimed</p>
            <p className="text-lg font-semibold">{naira(recon.unclaimed)}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Claims ({result.total})</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Member</TH>
              <TH>Status</TH>
              <TH>Payment method</TH>
              <TH>Bank</TH>
              <TH>Bank verified</TH>
              <TH>Claim ref</TH>
              <TH>Approved by</TH>
              <TH>Payment ref</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {result.items.map((c) => (
              <TR key={c.id}>
                <TD>
                  <Link href={`/members/${c.memberId}`} className="text-primary underline">
                    {c.member.fullName}
                  </Link>
                  <span className="ml-1 text-xs text-muted-foreground">({c.member.membershipNumber})</span>
                </TD>
                <TD>
                  <StatusBadge status={c.status} />
                  {c.status === "DISPUTED" && c.disputeNote && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">{c.disputeNote}</p>
                  )}
                  {c.status === "CANCELLED" && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">
                      By {c.cancelledByName ?? "?"}: {c.cancelReason}
                    </p>
                  )}
                </TD>
                <TD>{c.paymentMethod ?? "—"}</TD>
                <TD>
                  {c.bankAccountNumber ? `${c.bankName ?? ""} •••• ${c.bankAccountNumber.slice(-4)}` : "—"}
                </TD>
                <TD>{c.bankAccountNumber ? (c.bankVerifiedByName ?? "Pending") : "—"}</TD>
                <TD>{c.claimReference ?? "—"}</TD>
                <TD>{c.approvedByName ?? "—"}</TD>
                <TD>{c.paymentReference ?? "—"}</TD>
                <TD>
                  <ClaimRowActions
                    claimId={c.id}
                    declarationId={id}
                    status={c.status}
                    canManage={canManage}
                    canProcess={canProcess}
                    isAdmin={ctx.role === "ADMIN"}
                    sameUserApproval={c.approvedById === ctx.userId}
                    bankVerified={!!c.bankVerifiedAt}
                    proofUrl={c.proofOfPaymentFileName ? `/api/dividends/claims/${c.id}/proof` : null}
                  />
                </TD>
              </TR>
            ))}
            {result.items.length === 0 && (
              <TR>
                <TD colSpan={9} className="py-8 text-center text-muted-foreground">
                  No claims found.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
        <PaginationControls page={result.page} totalPages={result.totalPages} total={result.total} searchParams={{}} />
      </Card>
    </div>
  );
}
