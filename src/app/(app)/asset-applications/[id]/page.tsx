import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getApplication, checkAssetPurchaseEligibility } from "@/lib/services/assetApplications";
import { listMembers } from "@/lib/services/members";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { AssetApplicationActions } from "@/components/forms/asset-application-actions";
import { AssetAllocateForm } from "@/components/forms/asset-allocate-form";

export default async function AssetApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage("assetAcquisition.view");
  const { id } = await params;
  const application = await getApplication(ctx, id);
  const memberEligibility = await checkAssetPurchaseEligibility(application.memberId, ctx);
  const canManage = can(ctx.role, "assetAcquisition.manage");
  const canApprove = can(ctx.role, "approvals.manage") && canManage;
  const isOwnRequest = application.requestedById === ctx.userId;

  const availableUnits = application.asset.units
    .filter((u) => u.status === "AVAILABLE")
    .map((u) => ({ id: u.id, unitLabel: u.unitLabel, sellingPrice: Number(u.sellingPriceOverride ?? application.asset.sellingPrice) }));
  const canAllocate = canManage && (application.status === "APPROVED" || application.status === "WAITLISTED");
  const members = canAllocate ? await listMembers(ctx, { status: "ACTIVE" }) : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">{application.asset.title}</h1>
            <StatusBadge status={application.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {application.member.fullName} · {application.unitsRequested} unit(s) requested
          </p>
        </div>
        <AssetApplicationActions
          applicationId={id}
          status={application.status}
          isOwnRequest={isOwnRequest}
          canReview={canApprove}
          canCancel={canManage}
        />
      </div>

      {application.rejectionReason && (
        <Card>
          <CardContent className="pt-4 text-sm text-destructive">Rejected: {application.rejectionReason}</CardContent>
        </Card>
      )}
      {application.waitlistNote && (
        <Card>
          <CardContent className="pt-4 text-sm text-muted-foreground">Waitlist note: {application.waitlistNote}</CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <span className="text-muted-foreground">Proposed deposit:</span> {application.proposedDepositAmount ? naira(application.proposedDepositAmount) : "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Submitted:</span> {fmtDate(application.createdAt)}
          </div>
          {application.applicantNote && (
            <div className="sm:col-span-2">
              <span className="text-muted-foreground">Note:</span> {application.applicantNote}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Eligibility at a glance</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Savings balance</p>
            <p className="font-medium">{naira(memberEligibility.totalSavings)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Membership tenure</p>
            <p className="font-medium">{memberEligibility.monthsAsMember} month(s)</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Loan default check</p>
            <p className="font-medium">{memberEligibility.hasDefaultedLoan ? "Has a defaulted loan" : "Clear"}</p>
          </div>
        </CardContent>
      </Card>

      {application.allocations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Allocations</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Unit</TH>
                <TH>Selling price</TH>
                <TH>Owners</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {application.allocations.map((a) => (
                <TR key={a.id}>
                  <TD>
                    <a href={`/asset-allocations/${a.id}`} className="text-primary underline">
                      {a.unit.unitLabel}
                    </a>
                  </TD>
                  <TD>{naira(a.sellingPrice)}</TD>
                  <TD>{a.owners.map((o) => `${o.member.fullName} (${Number(o.sharePercent)}%)`).join(", ")}</TD>
                  <TD>
                    <StatusBadge status={a.status} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      {canAllocate && (
        <AssetAllocateForm
          applicationId={id}
          unitsRequested={application.unitsRequested}
          primaryMemberId={application.memberId}
          primaryMemberLabel={application.member.fullName}
          availableUnits={availableUnits}
          members={members.map((m) => ({ id: m.id, label: `${m.membershipNumber} — ${m.fullName}` }))}
        />
      )}
    </div>
  );
}
