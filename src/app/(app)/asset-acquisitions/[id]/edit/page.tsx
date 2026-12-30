import { requirePage } from "@/lib/auth/session";
import { getAsset } from "@/lib/services/assetAcquisitions";
import { listAccounts } from "@/lib/services/ledger";
import { num } from "@/lib/money";
import { AssetAcquisitionForm } from "@/components/forms/asset-acquisition-form";

export default async function EditAssetAcquisitionPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePage("assetAcquisition.manage");
  const { id } = await params;
  const [asset, accounts] = await Promise.all([getAsset(ctx, id), listAccounts(ctx)]);

  if (asset.status === "APPROVED") {
    throw new Error("This acquisition has already been approved and posted — it can no longer be edited.");
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Edit Asset Acquisition</h1>
      </div>
      <AssetAcquisitionForm
        accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type }))}
        initial={{
          id: asset.id,
          title: asset.title,
          category: asset.category,
          description: asset.description ?? "",
          location: asset.location ?? "",
          specification: asset.specification ?? "",
          acquisitionCost: String(num(asset.acquisitionCost)),
          acquisitionExpenses: String(num(asset.acquisitionExpenses)),
          sellingPrice: String(num(asset.sellingPrice)),
          totalUnits: String(asset.totalUnits),
          sellerName: asset.sellerName ?? "",
          sellerDetails: asset.sellerDetails ?? "",
          acquisitionDate: asset.acquisitionDate.toISOString().slice(0, 10),
          fundingSourceAccountId: asset.fundingSourceAccountId ?? "",
          fundingSourceNote: asset.fundingSourceNote ?? "",
          surveyPlanRef: asset.surveyPlanRef ?? "",
          certificateOfOccupancyRef: asset.certificateOfOccupancyRef ?? "",
          deedOfAssignmentRef: asset.deedOfAssignmentRef ?? "",
          titleRegistrationRef: asset.titleRegistrationRef ?? "",
        }}
      />
    </div>
  );
}
