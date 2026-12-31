import { redirect } from "next/navigation";
import { requirePage } from "@/lib/auth/session";
import { listAvailableAssetsForMembers, listMyApplications, checkAssetPurchaseEligibility } from "@/lib/services/assetApplications";
import { listMyAssetAllocations } from "@/lib/services/assetPayments";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { AssetApplicationForm } from "@/components/forms/asset-application-form";

export default async function MyAssetPurchasePage() {
  const ctx = await requirePage("self.request");
  if (!ctx.memberId) redirect("/me");
  const [assets, applications, eligibility, myAllocations] = await Promise.all([
    listAvailableAssetsForMembers(ctx),
    listMyApplications(ctx),
    checkAssetPurchaseEligibility(ctx.memberId, ctx),
    listMyAssetAllocations(ctx),
  ]);

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Asset Purchase</h1>
      <p className="text-sm text-muted-foreground">
        Browse assets the cooperative has made available for purchase, then apply. Your application goes to the
        Treasurer/Admin for review.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Available assets</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Title</TH>
              <TH>Category</TH>
              <TH>Location</TH>
              <TH>Selling Price</TH>
              <TH>Available Units</TH>
            </TR>
          </THead>
          <TBody>
            {assets.map((a) => (
              <TR key={a.id}>
                <TD>{a.title}</TD>
                <TD>{a.category.replace(/_/g, " ")}</TD>
                <TD>{a.location ?? "—"}</TD>
                <TD>{naira(a.sellingPrice)}</TD>
                <TD>{a.availableUnits}</TD>
              </TR>
            ))}
            {assets.length === 0 && (
              <TR>
                <TD colSpan={5} className="py-8 text-center text-muted-foreground">
                  No assets currently available for purchase.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      {assets.length > 0 && (
        <AssetApplicationForm
          mode="member"
          assets={assets.map((a) => ({ id: a.id, label: `${a.title} (${a.availableUnits} available)` }))}
          initialEligibility={eligibility}
        />
      )}

      {myAllocations.map((allocation) => (
        <Card key={allocation.id}>
          <CardHeader>
            <CardTitle>
              {allocation.unit.asset.title} — {allocation.unit.unitLabel}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-x-6 gap-y-2 p-4 text-sm sm:grid-cols-2">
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
      ))}

      <Card>
        <CardHeader>
          <CardTitle>My applications</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Asset</TH>
              <TH>Units</TH>
              <TH>Submitted</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {applications.map((a) => (
              <TR key={a.id}>
                <TD>{a.asset.title}</TD>
                <TD>{a.unitsRequested}</TD>
                <TD>{fmtDate(a.createdAt)}</TD>
                <TD>
                  <StatusBadge status={a.status} />
                  {a.status === "REJECTED" && a.rejectionReason && (
                    <p className="mt-0.5 max-w-[16rem] text-[11px] text-muted-foreground">{a.rejectionReason}</p>
                  )}
                </TD>
              </TR>
            ))}
            {applications.length === 0 && (
              <TR>
                <TD colSpan={4} className="py-8 text-center text-muted-foreground">
                  No applications yet.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
