import { redirect } from "next/navigation";
import { requirePage } from "@/lib/auth/session";
import { listAvailableAssetsForMembers, listMyApplications, checkAssetPurchaseEligibility } from "@/lib/services/assetApplications";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { AssetApplicationForm } from "@/components/forms/asset-application-form";

export default async function MyAssetPurchasePage() {
  const ctx = await requirePage("self.request");
  if (!ctx.memberId) redirect("/me");
  const [assets, applications, eligibility] = await Promise.all([
    listAvailableAssetsForMembers(ctx),
    listMyApplications(ctx),
    checkAssetPurchaseEligibility(ctx.memberId),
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
