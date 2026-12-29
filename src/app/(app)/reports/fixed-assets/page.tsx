import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getFixedAssetsAsOf } from "@/lib/services/fixedAssets";
import { listAccounts } from "@/lib/services/ledger";
import { FixedAssetRegister } from "@/components/forms/fixed-asset-form";
import { FixedAssetImportForm } from "@/components/forms/fixed-asset-import-form";
import { YearPicker } from "@/components/year-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default async function FixedAssetsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requirePage("reports.view");
  const sp = await searchParams;
  const year = Number(sp.year) || new Date().getFullYear();

  const summary = await getFixedAssetsAsOf(ctx, year);
  const canManage = can(ctx.role, "fixedAsset.manage");
  const accounts = canManage ? await listAccounts(ctx) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Fixed Assets &amp; Depreciation</h1>
          <p className="text-sm text-muted-foreground">
            Feeds the Depreciation line in Profit or Loss and the Fixed assets line in the Statement of Financial Position for the
            selected year. Acquiring or disposing of an asset also posts a balanced entry to the ledger, as a funding-source audit
            record.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <YearPicker year={year} basePath="/reports/fixed-assets" />
          <a href={`/api/exports/reports/fixed-assets?year=${year}`}>
            <Button variant="outline">Export XLSX</Button>
          </a>
        </div>
      </div>

      {!canManage && <p className="text-sm text-muted-foreground">You can view this register — only an Admin or Treasurer can add, dispose of, or remove assets.</p>}

      <FixedAssetRegister
        year={year}
        rows={summary.rows}
        canManage={canManage}
        accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type }))}
      />

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle>Bulk import</CardTitle>
            <p className="text-xs text-muted-foreground">
              Onboard an existing asset list from a spreadsheet — creates new assets the same as &quot;Add asset&quot; above, done in
              bulk. The whole file is validated before anything is created: if any row has a problem, nothing is added and every
              problem row is listed so you can fix and re-upload.
            </p>
          </CardHeader>
          <CardContent>
            <FixedAssetImportForm />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
