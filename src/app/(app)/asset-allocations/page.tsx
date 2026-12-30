import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { listAllocations } from "@/lib/services/assetAllocations";
import { getAssetArrears } from "@/lib/services/assetPayments";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge, Badge } from "@/components/ui/badge";

export default async function AssetAllocationsPage() {
  const ctx = await requirePage("assetAcquisition.view");
  const [allocations, arrears] = await Promise.all([listAllocations(ctx), getAssetArrears(ctx)]);
  const overdueByAllocationId = new Map(arrears.map((r) => [r.allocationId, r]));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Asset Allocations</h1>
        <p className="text-sm text-muted-foreground">{allocations.length} allocation(s) on record.</p>
      </div>

      {arrears.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>In arrears ({arrears.length})</CardTitle>
            <p className="text-xs text-muted-foreground">Overdue beyond the configured grace period — not auto-flagged as default.</p>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Asset</TH>
                <TH>Owner(s)</TH>
                <TH>Days overdue</TH>
                <TH>Overdue amount</TH>
                <TH>Outstanding balance</TH>
              </TR>
            </THead>
            <TBody>
              {arrears.map((r) => (
                <TR key={r.allocationId}>
                  <TD>
                    <Link href={`/asset-allocations/${r.allocationId}`} className="text-primary underline">
                      {r.assetTitle} — {r.unitLabel}
                    </Link>
                  </TD>
                  <TD>{r.ownerNames.join(", ")}</TD>
                  <TD>{r.daysOverdue}</TD>
                  <TD>{naira(r.overdueAmount)}</TD>
                  <TD>{naira(r.outstandingBalance)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <Card>
        <Table>
          <THead>
            <TR>
              <TH>Asset</TH>
              <TH>Unit</TH>
              <TH>Owner(s)</TH>
              <TH>Selling Price</TH>
              <TH>Allocated</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {allocations.map((a) => (
              <TR key={a.id}>
                <TD>{a.unit.asset.title}</TD>
                <TD>
                  <Link href={`/asset-allocations/${a.id}`} className="text-primary underline">
                    {a.unit.unitLabel}
                  </Link>
                </TD>
                <TD>{a.owners.map((o) => o.member.fullName).join(", ")}</TD>
                <TD>{naira(a.sellingPrice)}</TD>
                <TD>{fmtDate(a.allocatedAt)}</TD>
                <TD>
                  <div className="flex items-center gap-1">
                    <StatusBadge status={a.status} />
                    {overdueByAllocationId.has(a.id) && <Badge tone="red">Overdue</Badge>}
                  </div>
                </TD>
              </TR>
            ))}
            {allocations.length === 0 && (
              <TR>
                <TD colSpan={6} className="py-8 text-center text-muted-foreground">
                  No allocations on record.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
