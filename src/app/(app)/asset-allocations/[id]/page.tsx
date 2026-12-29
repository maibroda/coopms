import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getAllocation } from "@/lib/services/assetAllocations";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { AssetAllocationCancelButton } from "@/components/forms/asset-allocation-cancel-button";

export default async function AssetAllocationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage("assetAcquisition.view");
  const { id } = await params;
  const allocation = await getAllocation(ctx, id);
  const canManage = can(ctx.role, "assetAcquisition.manage");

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
        {canManage && allocation.status === "ACTIVE" && <AssetAllocationCancelButton allocationId={id} />}
      </div>

      {allocation.cancellationReason && (
        <Card>
          <CardContent className="pt-4 text-sm text-destructive">Cancelled: {allocation.cancellationReason}</CardContent>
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
    </div>
  );
}
