"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/settings";
import type { DividendDistributionMethod } from "@prisma/client";

type V = Record<string, unknown>;

export async function updateSettingsAction(v: V) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.updateSettings(ctx, {
        orgName: String(v.orgName ?? ""),
        logoUrl: v.logoUrl ? String(v.logoUrl) : null,
        currencySymbol: String(v.currencySymbol ?? "₦"),
        loanEligibilityMultiplier: Number(v.loanEligibilityMultiplier ?? 1.5),
      });
      return { message: "Settings updated." };
    },
    ["/settings/organization", "/", "/dashboard", "/me"],
  );
}

export async function createLoanProductAction(v: V) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.createLoanProduct(ctx, {
        name: String(v.name ?? ""),
        interestRate: Number(v.interestRate),
        durationMonths: Number(v.durationMonths),
        repaymentType: (v.repaymentType as "FLAT" | "REDUCING") ?? "FLAT",
      });
      return { message: "Loan product added." };
    },
    ["/settings/organization"],
  );
}

export async function setLoanProductActiveAction(id: string, isActive: boolean) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.setLoanProductActive(ctx, id, isActive);
      return { message: isActive ? "Loan product activated." : "Loan product deactivated." };
    },
    ["/settings/organization"],
  );
}

export async function setAppropriationRatesAction(v: V) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.setAppropriationRates(ctx, {
        reserveFundRate: Number(v.reserveFundRate),
        educationFundRate: Number(v.educationFundRate),
        dividendRate: Number(v.dividendRate),
        honorariumRate: Number(v.honorariumRate),
        meetingExpensesRate: Number(v.meetingExpensesRate),
        dividendSavingsRatio: Number(v.dividendSavingsRatio),
        dividendRepaymentRatio: Number(v.dividendRepaymentRatio),
      });
      return { message: "Appropriation and dividend policy updated." };
    },
    ["/settings/organization", "/dividends"],
  );
}

export async function setProductSalesOpenAction(open: boolean) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.setProductSalesOpen(ctx, open);
      return { message: open ? "Product Sales is now open." : "Product Sales is now closed." };
    },
    ["/settings/organization", "/sales", "/sales/new", "/me", "/me/request-purchase", "/dashboard"],
  );
}

export async function setDividendDistributionMethodAction(method: DividendDistributionMethod) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.setDividendDistributionMethod(ctx, method);
      return {
        message:
          method === "AUTOMATIC_BANK"
            ? "Default dividend distribution method is now Automatic Bank Payment."
            : "Default dividend distribution method is now Member Claim-Based.",
      };
    },
    ["/settings/organization", "/dividends"],
  );
}

export async function updateAssetPurchaseSettingsAction(v: V) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.updateAssetPurchaseSettings(ctx, {
        minMembershipMonths: Number(v.minMembershipMonths),
        minSavingsBalance: Number(v.minSavingsBalance),
        blockIfLoanDefaulted: v.blockIfLoanDefaulted === "true" || v.blockIfLoanDefaulted === "on",
        minDepositPercent: Number(v.minDepositPercent),
        maxInstalmentMonths: Number(v.maxInstalmentMonths),
        defaultInterestRatePercent: Number(v.defaultInterestRatePercent),
        adminChargePercent: Number(v.adminChargePercent),
        latePenaltyRatePercent: Number(v.latePenaltyRatePercent),
        gracePeriodDays: Number(v.gracePeriodDays),
        earlyRepaymentDiscountPercent: Number(v.earlyRepaymentDiscountPercent),
        cancellationChargePercent: Number(v.cancellationChargePercent),
      });
      return { message: "Asset purchase policy updated." };
    },
    ["/settings/organization", "/asset-applications", "/me/asset-purchase"],
  );
}
