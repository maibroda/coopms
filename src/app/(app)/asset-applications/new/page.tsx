import { requirePage } from "@/lib/auth/session";
import { listMembers } from "@/lib/services/members";
import { listAssets } from "@/lib/services/assetAcquisitions";
import { checkAssetPurchaseEligibility } from "@/lib/services/assetApplications";
import { AssetApplicationForm } from "@/components/forms/asset-application-form";

export default async function NewAssetApplicationPage({ searchParams }: { searchParams: Promise<{ memberId?: string }> }) {
  const ctx = await requirePage("assetAcquisition.manage");
  const { memberId } = await searchParams;
  const [members, assets] = await Promise.all([listMembers(ctx, { status: "ACTIVE" }), listAssets(ctx)]);
  const eligibleAssets = assets.filter((a) => a.status === "APPROVED" && a.units.some((u) => u.status === "AVAILABLE"));
  const eligibility = memberId ? await checkAssetPurchaseEligibility(memberId, ctx) : null;

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">New Asset Application</h1>
      <AssetApplicationForm
        mode="staff"
        members={members.map((m) => ({ id: m.id, label: `${m.membershipNumber} — ${m.fullName}` }))}
        assets={eligibleAssets.map((a) => ({
          id: a.id,
          label: `${a.title} (${a.units.filter((u) => u.status === "AVAILABLE").length} available)`,
        }))}
        defaultMemberId={memberId}
        initialEligibility={eligibility}
      />
    </div>
  );
}
