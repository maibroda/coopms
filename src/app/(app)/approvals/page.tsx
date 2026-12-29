import { requirePage } from "@/lib/auth/session";
import { listPendingLoans } from "@/lib/services/loans";
import { listPendingSales } from "@/lib/services/sales";
import { listPendingPaymentClaims } from "@/lib/services/paymentClaims";
import { listPendingAcquisitions } from "@/lib/services/assetAcquisitions";
import { listPendingApplications } from "@/lib/services/assetApplications";
import { listPendingAssetCancellations } from "@/lib/services/assetCancellations";
import { listAccounts } from "@/lib/services/ledger";
import { approveLoanAction, rejectLoanAction } from "@/app/actions/loans";
import { approveSaleAction, rejectSaleAction } from "@/app/actions/sales";
import { confirmPaymentClaimAction, rejectPaymentClaimAction } from "@/app/actions/paymentClaims";
import { approveAssetAcquisitionAction, rejectAssetAcquisitionAction } from "@/app/actions/assetAcquisitions";
import { approveAssetApplicationAction, rejectAssetApplicationAction } from "@/app/actions/assetApplications";
import { naira } from "@/lib/money";
import { periodName, fmtDate } from "@/lib/dates";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ApproveRejectButtons } from "@/components/forms/approve-reject-buttons";
import { AssetCancellationReviewForm } from "@/components/forms/asset-cancellation-review-form";

export default async function ApprovalsPage() {
  const ctx = await requirePage("approvals.manage");
  const [loans, sales, claims, acquisitions, applications, cancellations, accounts] = await Promise.all([
    listPendingLoans(ctx),
    listPendingSales(ctx),
    listPendingPaymentClaims(ctx),
    listPendingAcquisitions(ctx),
    listPendingApplications(ctx),
    listPendingAssetCancellations(ctx),
    listAccounts(ctx),
  ]);
  const refundAccounts = accounts.filter((a) => a.type !== "INCOME" && a.type !== "EXPENSE");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Approvals</h1>
        <p className="text-sm text-muted-foreground">
          Loan and purchase requests, and member-reported direct payments, all wait here until an Admin or
          Treasurer (other than whoever requested it) reviews them.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending loans ({loans.length})</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Member</TH>
              <TH>Amount</TH>
              <TH>Rate</TH>
              <TH>Type</TH>
              <TH>Start</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {loans.map((l) => (
              <TR key={l.id}>
                <TD>
                  {l.member.fullName}
                  {l.isExceptionRequest && (
                    <div className="mt-1">
                      <Badge tone="amber">Exception — Admin only</Badge>
                      <p className="mt-1 max-w-xs text-xs text-muted-foreground">{l.exceptionReason}</p>
                    </div>
                  )}
                </TD>
                <TD>{naira(l.loanAmount)}</TD>
                <TD>{Number(l.interestRate)}%</TD>
                <TD>{l.repaymentType}</TD>
                <TD>{periodName(l.startMonth)}</TD>
                <TD>
                  <ApproveRejectButtons onApprove={approveLoanAction.bind(null, l.id)} onReject={rejectLoanAction.bind(null, l.id)} />
                </TD>
              </TR>
            ))}
            {loans.length === 0 && (
              <TR>
                <TD colSpan={6} className="py-6 text-center text-muted-foreground">
                  Nothing pending.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending purchases ({sales.length})</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Member</TH>
              <TH>Item</TH>
              <TH>Cost</TH>
              <TH>Start</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {sales.map((s) => (
              <TR key={s.id}>
                <TD>
                  {s.member.fullName}
                  {s.isExceptionRequest && (
                    <div className="mt-1">
                      <Badge tone="amber">Exception — Admin only</Badge>
                      <p className="mt-1 max-w-xs text-xs text-muted-foreground">{s.exceptionReason}</p>
                    </div>
                  )}
                </TD>
                <TD>{s.itemName}</TD>
                <TD>{naira(s.cost)}</TD>
                <TD>{periodName(s.startMonth)}</TD>
                <TD>
                  <ApproveRejectButtons onApprove={approveSaleAction.bind(null, s.id)} onReject={rejectSaleAction.bind(null, s.id)} />
                </TD>
              </TR>
            ))}
            {sales.length === 0 && (
              <TR>
                <TD colSpan={5} className="py-6 text-center text-muted-foreground">
                  Nothing pending.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending direct payments ({claims.length})</CardTitle>
          <p className="text-xs text-muted-foreground">
            Verify each against the cooperative&apos;s bank statement before confirming.
          </p>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Member</TH>
              <TH>For</TH>
              <TH>Amount</TH>
              <TH>Paid on</TH>
              <TH>Reference</TH>
              <TH>Actions</TH>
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
                <TD>
                  <ApproveRejectButtons
                    onApprove={confirmPaymentClaimAction.bind(null, c.id)}
                    onReject={rejectPaymentClaimAction.bind(null, c.id)}
                  />
                </TD>
              </TR>
            ))}
            {claims.length === 0 && (
              <TR>
                <TD colSpan={6} className="py-6 text-center text-muted-foreground">
                  Nothing pending.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending asset acquisitions ({acquisitions.length})</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Title</TH>
              <TH>Category</TH>
              <TH>Acquisition Cost</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {acquisitions.map((a) => (
              <TR key={a.id}>
                <TD>
                  <a href={`/asset-acquisitions/${a.id}`} className="text-primary underline">
                    {a.title}
                  </a>
                </TD>
                <TD>{a.category.replace(/_/g, " ")}</TD>
                <TD>{naira(a.acquisitionCost)}</TD>
                <TD>
                  <ApproveRejectButtons
                    onApprove={() => approveAssetAcquisitionAction(a.id)}
                    onReject={(reason) => rejectAssetAcquisitionAction(a.id, reason)}
                  />
                </TD>
              </TR>
            ))}
            {acquisitions.length === 0 && (
              <TR>
                <TD colSpan={4} className="py-6 text-center text-muted-foreground">
                  Nothing pending.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending asset applications ({applications.length})</CardTitle>
          <p className="text-xs text-muted-foreground">
            Waitlisting, or a full eligibility review, is available from the application&apos;s own page.
          </p>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Member</TH>
              <TH>Asset</TH>
              <TH>Units</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {applications.map((a) => (
              <TR key={a.id}>
                <TD>{a.member.fullName}</TD>
                <TD>
                  <a href={`/asset-applications/${a.id}`} className="text-primary underline">
                    {a.asset.title}
                  </a>
                </TD>
                <TD>{a.unitsRequested}</TD>
                <TD>
                  <ApproveRejectButtons
                    onApprove={() => approveAssetApplicationAction(a.id)}
                    onReject={(reason) => rejectAssetApplicationAction(a.id, reason)}
                  />
                </TD>
              </TR>
            ))}
            {applications.length === 0 && (
              <TR>
                <TD colSpan={4} className="py-6 text-center text-muted-foreground">
                  Nothing pending.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending asset cancellations ({cancellations.length})</CardTitle>
          <p className="text-xs text-muted-foreground">
            Voiding the schedule entry and disposing of cash already collected — confirm or adjust the refund/forfeit split before approving.
          </p>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Asset</TH>
              <TH>Member(s)</TH>
              <TH>Reason</TH>
              <TH>Collected so far</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {cancellations.map((c) => {
              const netCollected = Number(c.allocation.totalPayable ?? 0) - Number(c.allocation.outstandingBalance ?? 0);
              return (
                <TR key={c.id}>
                  <TD>
                    <a href={`/asset-allocations/${c.allocationId}`} className="text-primary underline">
                      {c.allocation.unit.asset.title} — {c.allocation.unit.unitLabel}
                    </a>
                  </TD>
                  <TD>{c.allocation.owners.map((o) => o.member.fullName).join(", ")}</TD>
                  <TD>{c.reason}</TD>
                  <TD>{naira(netCollected)}</TD>
                  <TD>
                    <AssetCancellationReviewForm
                      cancellationId={c.id}
                      allocationId={c.allocationId}
                      netCollected={netCollected}
                      proposedRefundAmount={Number(c.proposedRefundAmount)}
                      proposedForfeitAmount={Number(c.proposedForfeitAmount)}
                      refundAccounts={refundAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))}
                    />
                  </TD>
                </TR>
              );
            })}
            {cancellations.length === 0 && (
              <TR>
                <TD colSpan={5} className="py-6 text-center text-muted-foreground">
                  Nothing pending.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
