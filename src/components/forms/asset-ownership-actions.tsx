"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startOwnershipDocumentationAction, transferOwnershipAction, closeOwnershipRecordAction } from "@/app/actions/assetOwnership";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function StartOwnershipDocumentationButton({ allocationId }: { allocationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const r = await startOwnershipDocumentationAction(allocationId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button size="sm" disabled={pending} onClick={submit}>
        Start ownership documentation
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Only an approver (approvals.manage) can actually transfer ownership — being fully paid and
 * having started documentation only gets this button to render; the required Ownership Transfer
 * document is still checked server-side before the transfer is allowed. */
export function TransferOwnershipButton({ allocationId, hasTransferDocument }: { allocationId: string; hasTransferDocument: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const r = await transferOwnershipAction(allocationId, note);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Transfer ownership
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-1">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="h-8 w-56 text-xs" />
        <Button size="sm" disabled={pending || !hasTransferDocument} onClick={submit}>
          Confirm transfer
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Back
        </Button>
      </div>
      {!hasTransferDocument && <p className="text-xs text-destructive">Attach an Ownership Transfer document below before transferring.</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function CloseOwnershipRecordButton({ allocationId }: { allocationId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const r = await closeOwnershipRecordAction(allocationId, note);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Close ownership record
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-1">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="h-8 w-56 text-xs" />
        <Button size="sm" disabled={pending} onClick={submit}>
          Confirm close
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Back
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
