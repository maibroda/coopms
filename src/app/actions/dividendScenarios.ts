"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/dividendScenarios";
import type { DividendCalculationBasis, InactiveMemberTreatment, NewJoinerTreatment } from "@prisma/client";

export async function createScenarioAction(input: {
  key: string;
  label: string;
  percentage: number;
  calculationBasis: DividendCalculationBasis;
  minQualifyingBalance?: number;
  inactiveMemberTreatment: InactiveMemberTreatment;
  newJoinerTreatment: NewJoinerTreatment;
}) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.createScenario(ctx, { ...input, minQualifyingBalance: input.minQualifyingBalance ?? null });
      return { message: "Scenario added." };
    },
    ["/dividends/scenarios"],
  );
}

export async function updateScenarioAction(
  id: string,
  input: {
    label: string;
    percentage: number;
    calculationBasis: DividendCalculationBasis;
    minQualifyingBalance?: number;
    inactiveMemberTreatment: InactiveMemberTreatment;
    newJoinerTreatment: NewJoinerTreatment;
  },
) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.updateScenario(ctx, id, { ...input, minQualifyingBalance: input.minQualifyingBalance ?? null });
      return { message: "Scenario updated." };
    },
    ["/dividends/scenarios"],
  );
}

export async function setScenarioActiveAction(id: string, isActive: boolean) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.setScenarioActive(ctx, id, isActive);
      return { message: isActive ? "Scenario enabled." : "Scenario disabled." };
    },
    ["/dividends/scenarios"],
  );
}

export async function deleteScenarioAction(id: string) {
  return act(
    "dividend.manage",
    async (ctx) => {
      await svc.deleteScenario(ctx, id);
      return { message: "Scenario deleted." };
    },
    ["/dividends/scenarios"],
  );
}
