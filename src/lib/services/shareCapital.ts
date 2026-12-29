import { db } from "@/lib/db";
import { num, round2 } from "@/lib/money";
import { logAudit } from "./auditLog";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";

function requirePerm(ctx: Ctx) {
  if (!can(ctx.role, "member.manage")) throw new ForbiddenError("member.manage");
}

/** Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection (lib/db.ts). */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

export async function listForMember(ctx: Ctx, memberId: string) {
  if (!can(ctx.role, "member.view")) throw new ForbiddenError("member.view");
  return db.shareCapitalContribution.findMany({ where: { memberId, ...orgScope(ctx) }, orderBy: { month: "desc" } });
}

/** Ongoing share-capital contributions are entered manually — there's no payroll-posting
 * workflow for this the way Contribution has via schedule.ts. Upserts by (memberId, month), same
 * "set, don't accumulate blindly" shape BalanceImport already uses for opening balances. */
export async function addContribution(ctx: Ctx, input: { memberId: string; month: Date; amount: number }) {
  requirePerm(ctx);
  if (!(input.amount >= 0)) throw new Error("Amount must be zero or greater.");
  const member = await db.member.findUniqueOrThrow({ where: { id: input.memberId, ...orgScope(ctx) } });

  const row = await db.shareCapitalContribution.upsert({
    where: { memberId_month: { memberId: input.memberId, month: input.month }, ...orgScope(ctx) },
    create: { memberId: input.memberId, month: input.month, amount: round2(input.amount), recordedById: ctx.userId, ...orgScope(ctx) },
    update: { amount: round2(input.amount), recordedById: ctx.userId },
  });

  await logAudit(ctx, {
    action: "SHARE_CAPITAL_CONTRIBUTION_RECORDED",
    entityType: "ShareCapitalContribution",
    entityId: row.id,
    after: { memberId: member.id, member: member.fullName, month: input.month, amount: num(row.amount) },
  });
  return row;
}
