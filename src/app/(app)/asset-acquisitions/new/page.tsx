import { requirePage } from "@/lib/auth/session";
import { listAccounts } from "@/lib/services/ledger";
import { AssetAcquisitionForm } from "@/components/forms/asset-acquisition-form";

export default async function NewAssetAcquisitionPage() {
  const ctx = await requirePage("assetAcquisition.manage");
  const accounts = await listAccounts(ctx);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">New Asset Acquisition</h1>
        <p className="text-sm text-muted-foreground">
          Registers the acquisition as a draft — nothing is posted to the ledger until it is submitted and approved.
        </p>
      </div>
      <AssetAcquisitionForm accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type }))} />
    </div>
  );
}
