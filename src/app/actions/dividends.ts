"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/dividends";
import { extendClaimDeadline } from "@/lib/services/dividendReminders";

export async function declareOrRecomputeDraftAction(year: number, declaredSurplus: number) {
  return act(
    "dividend.manage",
    async (ctx) => {
      const declaration = await svc.declareOrRecomputeDraft(ctx, { year, declaredSurplus });
      return { message: `${year} dividend declaration computed (draft).`, redirectTo: `/dividends/${declaration.id}` };
    },
    ["/dividends"],
  );
}

export async function approveDeclarationAction(
  id: string,
  claimDeadline?: string,
  reminderStage1Days?: number,
  reminderStage2Days?: number,
  reminderStage3Days?: number,
) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.approveDeclaration(ctx, id, {
        claimDeadline: claimDeadline ? new Date(claimDeadline) : undefined,
        reminderStage1Days: reminderStage1Days ?? null,
        reminderStage2Days: reminderStage2Days ?? null,
        reminderStage3Days: reminderStage3Days ?? null,
      });
      return { message: "Declaration approved, locked and members notified." };
    },
    ["/dividends", `/dividends/${id}`, "/me", "/me/dividends"],
  );
}

export async function extendClaimDeadlineAction(declarationId: string, newDeadline: string, reason: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await extendClaimDeadline(ctx, declarationId, new Date(newDeadline), reason);
      return { message: "Claim deadline extended and affected members notified." };
    },
    [`/dividends/${declarationId}`, `/dividends/${declarationId}/claims`, "/me/dividends"],
  );
}

export async function deleteDraftDeclarationAction(id: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.deleteDraftDeclaration(ctx, id);
      return { message: "Draft declaration deleted." };
    },
    ["/dividends"],
  );
}
