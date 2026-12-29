import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getAllocation } from "@/lib/services/assetAllocations";
import { getCachedAssetPurchaseSettings } from "@/lib/services/settings";
import { listAccounts } from "@/lib/services/ledger";
import { naira, round2 } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { AssetAllocationCancelButton } from "@/components/forms/asset-allocation-cancel-button";
import { AssetScheduleGenerateForm } from "@/components/forms/asset-schedule-generate-form";
import { AssetPaymentForm } from "@/components/forms/asset-payment-form";
import { AssetRestructureForm } from "@/components/forms/asset-restructure-form";
import { AssetCancellationProposeButton } from "@/components/forms/asset-cancellation-propose-button";
import { listAssetCancellationsForAllocation } from "@/lib/services/assetCancellations";

export default async function AssetAllocationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage("assetAcquisition.view");
  const { id } = await params;
  const allocation = await getAllocation(ctx, id);
  const canManage = can(ctx.role, "assetAcquisition.manage");
  const hasSchedule = allocation.numberOfInstalments != null;
  const accounts = canManage && hasSchedule ? await listAccounts(ctx) : [];
  const fundingAccounts = accounts.filter((a) => a.type !== "INCOME" && a.type !== "EXPENSE");
  const purchaseSettings = !hasSchedule && canManage ? await getCachedAssetPurchaseSettings() : null;
  const cancellations = hasSchedule ? await listAssetCancellationsForAllocation(ctx, id) : [];
  const hasPendingCancellation = cancellations.some((c) => c.status === "PROPOSED");
  const outstandingBalance = Number(allocation.outstandingBalance ?? 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">
              {allocation.unit.asset.title} — {allocation.unit.unitLabel}
            </h1>
            <StatusBadge status={allocation.status} />
          </div>
          <p className="text-sm text-muted-foreground">Allocated {fmtDate(allocation.allocatedAt)}</p>
        </div>
        {canManage && allocation.status === "ACTIVE" && !hasSchedule && <AssetAllocationCancelButton allocationId={id} />}
        {canManage && allocation.status === "ACTIVE" && hasSchedule && !hasPendingCancellation && outstandingBalance > 0 && (
          <AssetCancellationProposeButton allocationId={id} />
        )}
      </div>

      {allocation.cancellationReason && (
        <Card>
          <CardContent className="pt-4 text-sm text-destructive">Cancelled: {allocation.cancellationReason}</CardContent>
        </Card>
      )}

      {cancellations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Cancellation history</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Requested</TH>
                <TH>Reason</TH>
                <TH>Status</TH>
                <TH>Refund</TH>
                <TH>Forfeit</TH>
              </TR>
            </THead>
            <TBody>
              {cancellations.map((c) => (
                <TR key={c.id}>
                  <TD>{fmtDate(c.requestedAt)}</TD>
                  <TD>{c.reason}</TD>
                  <TD>
                    <StatusBadge status={c.status} />
                  </TD>
                  <TD>{c.finalRefundAmount != null ? naira(c.finalRefundAmount) : "—"}</TD>
                  <TD>{c.finalForfeitAmount != null ? naira(c.finalForfeitAmount) : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <span className="text-muted-foreground">Selling price:</span> {naira(allocation.sellingPrice)}
          </div>
          <div>
            <span className="text-muted-foreground">Application:</span>{" "}
            <a href={`/asset-applications/${allocation.applicationId}`} className="text-primary underline">
              View application
            </a>
          </div>
          {allocation.notes && (
            <div className="sm:col-span-2">
              <span className="text-muted-foreground">Notes:</span> {allocation.notes}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Owner(s)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 p-4 text-sm">
          {allocation.owners.map((o) => (
            <div key={o.id}>
              {o.member.fullName} — {Number(o.sharePercent)}% {o.isPrimary && <span className="text-xs text-muted-foreground">(primary)</span>}
            </div>
          ))}
        </CardContent>
      </Card>

      {!hasSchedule && canManage && allocation.status === "ACTIVE" && purchaseSettings && (
        <AssetScheduleGenerateForm
          allocationId={id}
          defaultDepositAmount={round2((Number(allocation.sellingPrice) * purchaseSettings.minDepositPercent) / 100)}
          defaultInterestRate={purchaseSettings.defaultInterestRatePercent}
        />
      )}

      {hasSchedule && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>Payment plan</CardTitle>
            {canManage && allocation.status === "ACTIVE" && Number(allocation.outstandingBalance) > 0 && (
              <AssetPaymentForm
                allocationId={id}
                accounts={fundingAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))}
                outstandingBalance={Number(allocation.outstandingBalance)}
              />
            )}
          </CardHeader>
          <CardContent className="grid gap-x-6 gap-y-2 p-4 text-sm sm:grid-cols-2">
            <div>
              <span className="text-muted-foreground">Deposit:</span> {naira(allocation.depositAmount)}
            </div>
            <div>
              <span className="text-muted-foreground">Admin charge:</span> {naira(allocation.adminChargeAmount)}
            </div>
            <div>
              <span className="text-muted-foreground">Interest rate:</span> {Number(allocation.interestRate)}%
            </div>
            <div>
              <span className="text-muted-foreground">Total payable:</span> {naira(allocation.totalPayable)}
            </div>
            <div>
              <span className="text-muted-foreground">Outstanding balance:</span> {naira(allocation.outstandingBalance)}
            </div>
          </CardContent>
          <Table>
            <THead>
              <TR>
                <TH>#</TH>
                <TH>Kind</TH>
                <TH>Due date</TH>
                <TH>Amount due</TH>
                <TH>Amount paid</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {allocation.instalments.map((row) => (
                <TR key={row.id}>
                  <TD>{row.periodIndex + 1}</TD>
                  <TD>{row.kind.replace(/_/g, " ")}</TD>
                  <TD>{fmtDate(row.dueDate)}</TD>
                  <TD>{naira(row.amountDue)}</TD>
                  <TD>{naira(row.amountPaid)}</TD>
                  <TD>
                    <StatusBadge status={row.status} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      {hasSchedule && canManage && allocation.status === "ACTIVE" && outstandingBalance > 0 && !hasPendingCancellation && (
        <AssetRestructureForm allocationId={id} defaultInterestRate={Number(allocation.interestRate ?? 0)} outstandingBalance={outstandingBalance} />
      )}

      {hasSchedule && allocation.payments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Payment history</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Date</TH>
                <TH>Amount</TH>
                <TH>Channel</TH>
                <TH>Destination</TH>
                <TH>Discount</TH>
                <TH>Balance after</TH>
              </TR>
            </THead>
            <TBody>
              {allocation.payments.map((p) => (
                <TR key={p.id}>
                  <TD>{fmtDate(p.paidOn)}</TD>
                  <TD>{naira(p.amount)}</TD>
                  <TD>{p.channel.replace(/_/g, " ")}</TD>
                  <TD>{p.destinationAccount.name}</TD>
                  <TD>{Number(p.discountApplied) > 0 ? naira(p.discountApplied) : "—"}</TD>
                  <TD>{naira(p.balanceAfter)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
