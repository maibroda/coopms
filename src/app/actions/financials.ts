"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/financials";
import { setLegacyFundOpeningBalances } from "@/lib/services/settings";

export async function addExpenseAction(year: number, label: string, amount: number) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.addExpense(ctx, { year, label, amount });
    },
    [`/reports/year-end-close`, "/reports/profit-and-loss", "/reports/trial-balance"],
  );
}

export async function deleteExpenseAction(id: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.deleteExpense(ctx, id);
    },
    [`/reports/year-end-close`, "/reports/profit-and-loss", "/reports/trial-balance"],
  );
}

export async function createBankAccountAction(name: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.createBankAccount(ctx, name);
    },
    [`/reports/year-end-close`],
  );
}

export async function setBankAccountBalanceAction(bankAccountId: string, year: number, balance: number) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.setBankAccountBalance(ctx, { bankAccountId, year, balance });
    },
    [`/reports/year-end-close`, "/reports/financial-position", "/reports/trial-balance"],
  );
}

export async function saveYearCloseAction(input: svc.YearCloseInput) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.saveYearClose(ctx, input);
      return { message: `${input.year}'s financial year close saved (draft).` };
    },
    [`/reports/year-end-close`, "/reports/trial-balance", "/reports/profit-and-loss", "/reports/financial-position", "/reports/comparative-analysis"],
  );
}

export async function approveYearCloseAction(year: number) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.approveYearClose(ctx, year);
      return { message: `${year}'s financial year close approved and locked.` };
    },
    [`/reports/year-end-close`, "/reports/trial-balance", "/reports/profit-and-loss", "/reports/financial-position", "/reports/comparative-analysis"],
  );
}

export async function setLegacyFundOpeningBalancesAction(legacyReserveFundOpeningBalance: number, legacyEducationFundOpeningBalance: number) {
  return act(
    "settings.manage",
    async (ctx) => {
      await setLegacyFundOpeningBalances(ctx, { legacyReserveFundOpeningBalance, legacyEducationFundOpeningBalance });
    },
    [`/reports/year-end-close`, "/reports/financial-position", "/reports/trial-balance"],
  );
}
