"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { retryNotificationDeliveryAction } from "@/app/actions/notifications";
import { Button } from "@/components/ui/button";

export function RetryDeliveryButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const r = await retryNotificationDeliveryAction(id);
            if (!r.ok) return setError(r.error ?? "Something went wrong.");
            router.refresh();
          });
        }}
      >
        {pending ? "Retrying…" : "Retry"}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
