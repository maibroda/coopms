import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getAsset } from "@/lib/services/assetAcquisitions";
import { listAssetDocuments } from "@/lib/services/assetAcquisitions";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AssetAcquisitionActions } from "@/components/forms/asset-acquisition-actions";
import { AssetDocumentList } from "@/components/forms/asset-document-list";

export default async function AssetAcquisitionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage("assetAcquisition.view");
  const { id } = await params;
  const [asset, documents] = await Promise.all([getAsset(ctx, id), listAssetDocuments(ctx, "ASSET", id)]);
  const canManage = can(ctx.role, "assetAcquisition.manage");
  const canApprove = can(ctx.role, "approvals.manage") && canManage;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">{asset.title}</h1>
            <StatusBadge status={asset.status} />
          </div>
          <p className="text-sm text-muted-foreground">{asset.category.replace(/_/g, " ")}</p>
        </div>
        <div className="flex items-center gap-2">
          {asset.status !== "APPROVED" && canManage && (
            <Link href={`/asset-acquisitions/${id}/edit`}>
              <Button variant="outline">Edit</Button>
            </Link>
          )}
          <AssetAcquisitionActions assetId={id} status={asset.status} canManage={canManage} canApprove={canApprove} />
        </div>
      </div>

      {asset.rejectionReason && (
        <Card>
          <CardContent className="pt-4 text-sm text-destructive">Rejected: {asset.rejectionReason}</CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <span className="text-muted-foreground">Location:</span> {asset.location ?? "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Specification:</span> {asset.specification ?? "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Acquisition cost:</span> {naira(asset.acquisitionCost)}
          </div>
          <div>
            <span className="text-muted-foreground">Acquisition expenses:</span> {naira(asset.acquisitionExpenses)}
          </div>
          <div>
            <span className="text-muted-foreground">Selling price:</span> {naira(asset.sellingPrice)}
          </div>
          <div>
            <span className="text-muted-foreground">Acquisition date:</span> {fmtDate(asset.acquisitionDate)}
          </div>
          <div>
            <span className="text-muted-foreground">Seller:</span> {asset.sellerName ?? "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Funding source:</span> {asset.fundingSourceAccount?.name ?? "—"}
          </div>
          {asset.description && (
            <div className="sm:col-span-2">
              <span className="text-muted-foreground">Description:</span> {asset.description}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Legal documentation references</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <span className="text-muted-foreground">Survey plan:</span> {asset.surveyPlanRef ?? "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Certificate of occupancy:</span> {asset.certificateOfOccupancyRef ?? "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Deed of assignment:</span> {asset.deedOfAssignmentRef ?? "—"}
          </div>
          <div>
            <span className="text-muted-foreground">Title registration:</span> {asset.titleRegistrationRef ?? "—"}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Units ({asset.units.length})</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Label</TH>
              <TH>Selling price</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {asset.units.map((u) => (
              <TR key={u.id}>
                <TD>{u.unitLabel}</TD>
                <TD>{naira(u.sellingPriceOverride ?? asset.sellingPrice)}</TD>
                <TD>
                  <StatusBadge status={u.status} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
        </CardHeader>
        <CardContent>
          <AssetDocumentList
            entityId={id}
            canManage={canManage}
            documents={documents.map((d) => ({ id: d.id, documentType: d.documentType, fileName: d.fileName, createdAt: d.createdAt.toISOString() }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
