import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { listScenarios } from "@/lib/services/dividendScenarios";
import { DividendScenarioManager } from "@/components/forms/dividend-scenario-form";

export default async function DividendScenariosPage() {
  const ctx = await requirePage("dividend.view");
  const scenarios = await listScenarios(ctx);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold">Dividend allocation scenarios</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          How the dividend pool is split among members — open-ended, not fixed to savings and loan repayments. The pre-seeded Savings
          (60%) and Loan repayments (40%) scenarios reproduce the cooperative&apos;s existing policy exactly until changed here.
        </p>
        <Link href="/dividends" className="text-sm text-primary underline">
          ← Back to dividends
        </Link>
      </div>
      <DividendScenarioManager scenarios={scenarios} />
    </div>
  );
}
