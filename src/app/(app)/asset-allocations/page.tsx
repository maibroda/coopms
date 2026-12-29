import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { listAllocations } from "@/lib/services/assetAllocations";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";

export default async function AssetAllocationsPage() {
  const ctx = await requirePage("assetAcquisition.view");
  const allocations = await listAllocations(ctx);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Asset Allocations</h1>
        <p className="text-sm text-muted-foreground">{allocations.length} allocation(s) on record.</p>
      </div>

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
                  <StatusBadge status={a.status} />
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
