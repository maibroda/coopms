"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/ledger";
import type { AccountType } from "@prisma/client";
import type { JournalEntryLineInput } from "@/lib/services/ledger";

const REVALIDATE_PATHS = ["/reports/ledger", "/reports/ledger/accounts", "/reports/ledger/trial-balance"];

export async function createAccountAction(code: string, name: string, type: AccountType) {
  return act(
    "ledger.manage",
    async (ctx) => {
      await svc.createAccount(ctx, { code, name, type });
      return { message: "Account created." };
    },
    REVALIDATE_PATHS,
  );
}

export async function deactivateAccountAction(id: string) {
  return act(
    "ledger.manage",
    async (ctx) => {
      await svc.deactivateAccount(ctx, id);
      return { message: "Account deactivated." };
    },
    REVALIDATE_PATHS,
  );
}

export async function postJournalEntryAction(
  entryDate: string,
  reference: string,
  memo: string,
  lines: JournalEntryLineInput[],
) {
  return act(
    "ledger.manage",
    async (ctx) => {
      await svc.postJournalEntry(ctx, { entryDate, reference, memo, lines });
      return { message: "Entry posted." };
    },
    REVALIDATE_PATHS,
  );
}

export async function voidJournalEntryAction(id: string, reason: string) {
  return act(
    "ledger.manage",
    async (ctx) => {
      await svc.voidJournalEntry(ctx, id, reason);
      return { message: "Entry voided." };
    },
    REVALIDATE_PATHS,
  );
}
