"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/dividendClaims";
import type { DividendPaymentMethod } from "@prisma/client";

export async function claimDividendAction(input: {
  claimId: string;
  paymentMethod: DividendPaymentMethod;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
}) {
  return act(
    "self.request",
    async (ctx) => {
      const claim = await svc.claimDividend(ctx, input);
      return {
        message: claim.status === "REINVESTED" ? "Dividend reinvested into your savings." : "Dividend claim submitted.",
      };
    },
    ["/me/dividends", `/dividends`],
  );
}
