import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { getFixedAssetsAsOf } from "@/lib/services/fixedAssets";
import { listAccounts } from "@/lib/services/ledger";
import { FixedAssetRegister } from "@/components/forms/fixed-asset-form";
import { YearPicker } from "@/components/year-picker";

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
        <YearPicker year={year} basePath="/reports/fixed-assets" />
      </div>

      {!canManage && <p className="text-sm text-muted-foreground">You can view this register — only an Admin or Treasurer can add, dispose of, or remove assets.</p>}

      <FixedAssetRegister
        year={year}
        rows={summary.rows}
        canManage={canManage}
        accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type }))}
      />
    </div>
  );
}
