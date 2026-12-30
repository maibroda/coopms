import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { Card, CardContent } from "@/components/ui/card";

const REPORTS = [
  { href: "/reports/asset-acquisitions/summary", label: "Asset Summary", description: "Per-acquisition rollup — units allocated/available, cost, collected and outstanding." },
  { href: "/reports/asset-acquisitions/member-purchases", label: "Member Asset Purchase", description: "Per-member rollup across every unit they hold, paid vs outstanding." },
  { href: "/reports/asset-acquisitions/instalment-collection", label: "Instalment Collection", description: "Every payment collected in a window, with principal/interest split." },
  { href: "/reports/asset-acquisitions/allocations", label: "Asset Allocation", description: "Per-allocation detail — status, schedule, outstanding balance." },
  { href: "/reports/asset-acquisitions/arrears", label: "Default & Arrears", description: "Allocations currently overdue past their grace period." },
  { href: "/reports/asset-acquisitions/financial", label: "Financial", description: "Ledger movement on this module's property, receivable and income accounts." },
];

export default async function AssetAcquisitionReportsPage() {
  await requirePage("reports.view");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Asset Acquisition &amp; Ownership Reports</h1>
        <p className="text-sm text-muted-foreground">Reports covering the asset acquisition, allocation and instalment-purchase module.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((r) => (
          <Link key={r.href} href={r.href}>
            <Card className="h-full transition-colors hover:border-primary/40 hover:bg-accent/40">
              <CardContent className="p-4">
                <p className="font-medium">{r.label}</p>
                <p className="text-xs text-muted-foreground">{r.description}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
