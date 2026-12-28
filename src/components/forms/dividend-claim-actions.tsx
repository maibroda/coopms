"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  verifyBankDetailsAction,
  approveForPaymentAction,
  startProcessingAction,
  markProcessedAction,
  markFailedAction,
  resolveDisputeAction,
  cancelClaimAction,
  processDueRemindersAndExpiryAction,
  recheckBankDetailsAction,
} from "@/app/actions/dividendPayments";
import { extendClaimDeadlineAction } from "@/app/actions/dividends";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CANCELLABLE_STATUSES = [
  "AWAITING_CLAIM",
  "CLAIMED",
  "PENDING_VERIFICATION",
  "APPROVED_FOR_PAYMENT",
  "DISPUTED",
  "MISSING_BANK_DETAILS",
  "EXPIRED_UNCLAIMED",
];

export function ClaimRowActions({ claimId, declarationId, status, canManage, canProcess, isAdmin, sameUserApproval, bankVerified, proofUrl }: {
  claimId: string;
  declarationId: string;
  status: string;
  canManage: boolean;
  canProcess: boolean;
  /** Only an Admin may cancel a claim (see cancelClaim() in dividendPayments.ts). */
  isAdmin: boolean;
  /** True when the signed-in user is also the one who approved this claim for payment —
   * processing it would violate separation of duties, so the process actions are disabled here
   * rather than letting the user hit the server-side rejection. */
  sameUserApproval?: boolean;
  /** True once a staff member has ticked off that the claimed bank details were independently
   * checked. Approve for payment is hidden behind this until it's done. */
  bankVerified?: boolean;
  /** Set once a payment has been recorded with an attached receipt/screenshot. */
  proofUrl?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showProcessForm, setShowProcessForm] = useState(false);
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function verifyBankDetails() {
    setError(null);
    startTransition(async () => {
      const r = await verifyBankDetailsAction(claimId, declarationId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function approveForPayment() {
    setError(null);
    startTransition(async () => {
      const r = await approveForPaymentAction(claimId, declarationId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function markProcessed() {
    setError(null);
    if (!paymentReference.trim()) return setError("Payment reference is required.");
    const proofFile = fileInputRef.current?.files?.[0];
    startTransition(async () => {
      const r = await markProcessedAction(claimId, declarationId, { paymentReference, paymentDate, proofOfPaymentNote: note, proofFile });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setShowProcessForm(false);
      router.refresh();
    });
  }

  function markFailed() {
    const reason = prompt("Reason the payment failed:");
    if (!reason) return;
    setError(null);
    startTransition(async () => {
      const r = await markFailedAction(claimId, declarationId, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function startProcessing() {
    setError(null);
    startTransition(async () => {
      const r = await startProcessingAction(claimId, declarationId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function resolveDispute() {
    const note = prompt("Resolution note (optional):") ?? undefined;
    setError(null);
    startTransition(async () => {
      const r = await resolveDisputeAction(claimId, declarationId, note);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function cancelClaim() {
    const reason = prompt("Reason for cancelling this claim:");
    if (!reason) return;
    setError(null);
    startTransition(async () => {
      const r = await cancelClaimAction(claimId, declarationId, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function recheckBankDetails() {
    setError(null);
    startTransition(async () => {
      const r = await recheckBankDetailsAction(claimId, declarationId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (showProcessForm) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <Input className="w-32" placeholder="Payment ref" value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} />
        <Input className="w-32" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        <Input className="w-32" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="block w-44 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-xs"
        />
        <Button size="sm" disabled={pending} onClick={markProcessed}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setShowProcessForm(false)}>
          Cancel
        </Button>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {(canManage || canProcess) && (status === "CLAIMED" || status === "PENDING_VERIFICATION") && !bankVerified && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={verifyBankDetails}>
          Verify bank details
        </Button>
      )}
      {canManage && (status === "CLAIMED" || status === "PENDING_VERIFICATION") && bankVerified && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={approveForPayment}>
          Approve for payment
        </Button>
      )}
      {canProcess && (status === "APPROVED_FOR_PAYMENT" || status === "PAYMENT_PROCESSING") && sameUserApproval && (
        <p className="text-xs text-muted-foreground">You approved this — a different user must process it.</p>
      )}
      {canProcess && status === "APPROVED_FOR_PAYMENT" && !sameUserApproval && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={startProcessing}>
          Start processing
        </Button>
      )}
      {canProcess && (status === "APPROVED_FOR_PAYMENT" || status === "PAYMENT_PROCESSING") && !sameUserApproval && (
        <>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setShowProcessForm(true)}>
            Mark paid
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={markFailed}>
            Mark failed
          </Button>
        </>
      )}
      {canManage && status === "DISPUTED" && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={resolveDispute}>
          Resolve dispute
        </Button>
      )}
      {canManage && status === "MISSING_BANK_DETAILS" && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={recheckBankDetails}>
          Recheck bank details
        </Button>
      )}
      {status === "EXPIRED_UNCLAIMED" && <p className="text-xs text-muted-foreground">Unclaimed — extend the deadline to reopen.</p>}
      {isAdmin && CANCELLABLE_STATUSES.includes(status) && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={cancelClaim}>
          Cancel claim
        </Button>
      )}
      {status === "PAID" && proofUrl && (
        <a href={proofUrl} target="_blank" rel="noreferrer" className="text-xs text-primary underline">
          View proof
        </a>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Admin-only, reason required — see extendClaimDeadline() in dividendReminders.ts. Operates on
 * the whole declaration (its own claimDeadline plus every AWAITING_CLAIM/EXPIRED_UNCLAIMED claim
 * under it), not one row, since the deadline itself is a declaration-level field. */
export function ExtendDeadlineButton({ declarationId }: { declarationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [showForm, setShowForm] = useState(false);
  const [newDeadline, setNewDeadline] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function extend() {
    setError(null);
    if (!newDeadline) return setError("A new deadline is required.");
    if (!reason.trim()) return setError("A reason is required.");
    startTransition(async () => {
      const r = await extendClaimDeadlineAction(declarationId, newDeadline, reason);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setShowForm(false);
      router.refresh();
    });
  }

  if (!showForm) {
    return (
      <Button size="sm" variant="outline" onClick={() => setShowForm(true)}>
        Extend deadline
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Input className="w-36" type="date" value={newDeadline} onChange={(e) => setNewDeadline(e.target.value)} />
      <Input className="w-48" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button size="sm" disabled={pending} onClick={extend}>
        Save
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
        Cancel
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function ProcessRemindersButton({ declarationId }: { declarationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const r = await processDueRemindersAndExpiryAction(declarationId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setMessage(r.message ?? "Done.");
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={run}>
        {pending ? "Processing…" : "Process due reminders & expiry"}
      </Button>
      {message && <p className="text-xs text-emerald-700">{message}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
