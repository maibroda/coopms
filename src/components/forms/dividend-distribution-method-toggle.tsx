"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setDividendDistributionMethodAction } from "@/app/actions/settings";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { DividendDistributionMethod } from "@prisma/client";

export function DividendDistributionMethodToggle({ method }: { method: DividendDistributionMethod }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const isAutomatic = method === "AUTOMATIC_BANK";

  function set(next: DividendDistributionMethod) {
    startTransition(async () => {
      await setDividendDistributionMethodAction(next);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Badge tone="blue">{isAutomatic ? "Automatic Bank Payment" : "Member Claim-Based"}</Badge>
      <Button size="sm" variant="outline" disabled={pending || !isAutomatic} onClick={() => set("CLAIM_BASED")}>
        Use Member Claim-Based
      </Button>
      <Button size="sm" variant="outline" disabled={pending || isAutomatic} onClick={() => set("AUTOMATIC_BANK")}>
        Use Automatic Bank Payment
      </Button>
    </div>
  );
}
