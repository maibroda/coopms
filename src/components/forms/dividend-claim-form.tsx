"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { claimDividendAction } from "@/app/actions/dividendClaims";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { naira } from "@/lib/money";

function mask(acct: string) {
  return acct.length <= 4 ? acct : `${"•".repeat(acct.length - 4)}${acct.slice(-4)}`;
}

export function DividendClaimForm({
  claimId,
  year,
  totalDividend,
  defaultBankName,
  defaultAccountNumber,
  defaultAccountName,
}: {
  claimId: string;
  year: number;
  totalDividend: number;
  defaultBankName?: string | null;
  defaultAccountNumber?: string | null;
  defaultAccountName?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<"BANK" | "REINVEST" | null>(null);
  const [bankName, setBankName] = useState(defaultBankName ?? "");
  const [bankAccountNumber, setBankAccountNumber] = useState(defaultAccountNumber ?? "");
  const [bankAccountName, setBankAccountName] = useState(defaultAccountName ?? "");
  const [confirming, setConfirming] = useState(false);

  function submit() {
    setError(null);
    if (!method) return setError("Choose how you'd like to receive your dividend.");
    if (method === "BANK" && (!bankName.trim() || !bankAccountNumber.trim() || !bankAccountName.trim())) {
      return setError("Bank name, account number and account name are required.");
    }
    startTransition(async () => {
      const r = await claimDividendAction({
        claimId,
        paymentMethod: method,
        bankName: method === "BANK" ? bankName : undefined,
        bankAccountNumber: method === "BANK" ? bankAccountNumber : undefined,
        bankAccountName: method === "BANK" ? bankAccountName : undefined,
      });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  if (confirming) {
    return (
      <Card className="border-primary/40">
        <CardHeader>
          <CardTitle>Confirm your {year} dividend claim</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <p className="text-sm">
            Amount: <span className="font-semibold">{naira(totalDividend)}</span>
          </p>
          {method === "REINVEST" ? (
            <p className="text-sm text-muted-foreground">This will be credited to your savings as a reinvestment.</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Paid by bank transfer to {bankName}, account {mask(bankAccountNumber)} ({bankAccountName}).
            </p>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={pending} onClick={submit}>
              {pending ? "Submitting…" : "Confirm claim"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Back
            </Button>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle>Claim your {year} dividend — {naira(totalDividend)}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <div className="flex gap-2">
          <Button size="sm" variant={method === "BANK" ? "default" : "outline"} onClick={() => setMethod("BANK")}>
            Pay to my bank account
          </Button>
          <Button size="sm" variant={method === "REINVEST" ? "default" : "outline"} onClick={() => setMethod("REINVEST")}>
            Reinvest into my savings
          </Button>
        </div>
        {method === "BANK" && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <Label htmlFor="bankName">Bank name</Label>
              <Input id="bankName" value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="bankAccountNumber">Account number</Label>
              <Input id="bankAccountNumber" value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="bankAccountName">Account name</Label>
              <Input id="bankAccountName" value={bankAccountName} onChange={(e) => setBankAccountName(e.target.value)} />
            </div>
          </div>
        )}
        {method && (
          <Button size="sm" onClick={() => setConfirming(true)}>
            Continue
          </Button>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
