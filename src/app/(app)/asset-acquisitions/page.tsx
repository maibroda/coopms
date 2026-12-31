import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { listAssets } from "@/lib/services/assetAcquisitions";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function AssetAcquisitionsPage() {
  const ctx = await requirePage("assetAcquisition.view");
  const [assets, settings] = await Promise.all([listAssets(ctx), getCachedSettings(ctx)]);
  const canManage = can(ctx.role, "assetAcquisition.manage");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Asset Register</h1>
          <p className="text-sm text-muted-foreground">{assets.length} asset(s) acquired for resale to members.</p>
        </div>
        <div className="flex gap-2">
          <a href="/api/exports/asset-acquisitions">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
          {canManage && (
            <Link href="/asset-acquisitions/new">
              <Button>New acquisition</Button>
            </Link>
          )}
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Asset Register" periodLabel={`${assets.length} asset(s)`} generatedBy={ctx.name} />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Title</TH>
                <TH>Category</TH>
                <TH>Units</TH>
                <TH>Acquisition Cost</TH>
                <TH>Selling Price</TH>
                <TH>Acquisition Date</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {assets.map((a) => (
                <TR key={a.id}>
                  <TD>
                    <Link href={`/asset-acquisitions/${a.id}`} className="text-primary underline">
                      {a.title}
                    </Link>
                  </TD>
                  <TD>{a.category.replace(/_/g, " ")}</TD>
                  <TD>{a.totalUnits}</TD>
                  <TD>{naira(a.acquisitionCost)}</TD>
                  <TD>{naira(a.sellingPrice)}</TD>
                  <TD>{fmtDate(a.acquisitionDate)}</TD>
                  <TD>
                    <StatusBadge status={a.status} />
                  </TD>
                </TR>
              ))}
              {assets.length === 0 && (
                <TR>
                  <TD colSpan={7} className="py-8 text-center text-muted-foreground">
                    No asset acquisitions on record.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
