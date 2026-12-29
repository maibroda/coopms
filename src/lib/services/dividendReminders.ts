import { db } from "@/lib/db";
import { logAudit } from "./auditLog";
import { notifyMember, notifyMany, activeStaffUserIds } from "./notifications";
import { maybeNotifyReconciliationNeeded } from "./dividendPayments";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError } from "@/lib/auth/permissions";

function requireManage(ctx: Ctx) {
  if (!can(ctx.role, "dividend.manage")) throw new ForbiddenError("dividend.manage");
}

/**
 * Belt-and-braces multi-org scoping alongside the Prisma extension's automatic injection
 * (lib/db.ts). Resolves to no filter at all for SYSTEM_CTX (no organizationId set) — correct for
 * now, since runAllDueRemindersAndExpiry() is an unattended, cross-org-unaware sweep; making it
 * org-aware is Phase 2+ work (multi-org membership), not this PR's.
 */
function orgScope(ctx: Ctx): { organizationId: string } | Record<string, never> {
  return ctx.organizationId ? { organizationId: ctx.organizationId } : {};
}

export interface ReminderExpiryResult {
  remindersSent: number;
  expired: number;
}

/** Not a real signed-in user — AuditLog.actorId/actorName are plain strings with no foreign-key
 * constraint, so this is safe to log against. Needs ADMIN for requireManage()'s dividend.manage
 * check (the only role that holds it). Used only by runAllDueRemindersAndExpiry() below, never
 * exposed to a request. */
const SYSTEM_CTX: Ctx = { userId: "system", role: "ADMIN", name: "Automated scheduler", email: "system@coopms.local" };

/** Idempotent via DividendClaim.remindersSent + current status, so running it twice in a row (or
 * daily, unattended) never double-sends a reminder or double-expires a claim. Shared by the
 * staff-triggered processDueRemindersAndExpiry() below and the unattended
 * runAllDueRemindersAndExpiry() — callers are responsible for their own permission check. */
async function sweepDeclaration(ctx: Ctx, declarationId: string): Promise<ReminderExpiryResult> {
  const declaration = await db.surplusDeclaration.findUniqueOrThrow({ where: { id: declarationId, ...orgScope(ctx) } });
  if (!declaration.claimDeadline) throw new Error("This declaration has no claim deadline set.");

  const now = new Date();
  const stages = [declaration.reminderStage1Days, declaration.reminderStage2Days, declaration.reminderStage3Days];

  const claims = await db.dividendClaim.findMany({
    where: { declarationId, status: "AWAITING_CLAIM", claimDeadline: { not: null }, ...orgScope(ctx) },
  });

  let remindersSent = 0;
  let expired = 0;

  for (const claim of claims) {
    const deadline = claim.claimDeadline!;
    if (now >= deadline) {
      // Expired without a claim — no money moves. Parked at EXPIRED_UNCLAIMED as an outstanding
      // liability for admin review (see the "Unclaimed dividends" list), until staff either
      // extend the deadline (extendClaimDeadline below) or otherwise resolve it. Earlier versions
      // of this sweep auto-reinvested into the member's savings instead (EXPIRED_REINVESTED,
      // still used by historical rows) — that policy was deliberately changed going forward.
      await db.dividendClaim.update({
        where: { id: claim.id, ...orgScope(ctx) },
        data: { status: "EXPIRED_UNCLAIMED" },
      });
      await logAudit(ctx, {
        action: "DIVIDEND_CLAIM_EXPIRED_UNCLAIMED",
        entityType: "DividendClaim",
        entityId: claim.id,
        before: { status: "AWAITING_CLAIM" },
        after: { status: "EXPIRED_UNCLAIMED" },
      });
      await notifyMember(claim.memberId, {
        category: "DIVIDEND_CLAIM_REMINDER",
        title: `${declaration.year} dividend unclaimed`,
        body: `You did not claim your ${declaration.year} dividend before the deadline. It remains on record as unclaimed — contact the cooperative office.`,
        linkHref: "/me/dividends",
      });
      expired++;
      continue;
    }

    const daysLeft = Math.ceil((deadline.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
    const nextStageIndex = claim.remindersSent; // 0-based: next unsent stage
    const stageDays = stages[nextStageIndex];
    if (stageDays != null && daysLeft <= stageDays) {
      await db.dividendClaim.update({ where: { id: claim.id, ...orgScope(ctx) }, data: { remindersSent: claim.remindersSent + 1 } });
      await notifyMember(claim.memberId, {
        category: "DIVIDEND_CLAIM_REMINDER",
        title: `Reminder: claim your ${declaration.year} dividend`,
        body: `You have an unclaimed ${declaration.year} dividend. Claim it in My Dividends before ${declaration.claimDeadline.toDateString()}.`,
        linkHref: "/me/dividends",
      });
      remindersSent++;
    }
  }

  if (expired > 0) await maybeNotifyReconciliationNeeded(declarationId);

  return { remindersSent, expired };
}

/** Staff-triggered ad hoc run for one declaration, from the "Process due reminders & expiry"
 * button on the claims page. */
export async function processDueRemindersAndExpiry(ctx: Ctx, declarationId: string): Promise<ReminderExpiryResult> {
  requireManage(ctx);
  return sweepDeclaration(ctx, declarationId);
}

/** Admin-only, reason required — same pattern as cancelClaim() in dividendPayments.ts — the
 * spec's own rule that any extension of a claim period "must require appropriate authorization
 * and be recorded in the audit trail." Pushes the declaration's own deadline forward and reopens
 * every claim still AWAITING_CLAIM or already EXPIRED_UNCLAIMED under it to the new date, so a
 * claim parked by a past sweep becomes claimable again. Claims already resolved one way or
 * another (paid, reinvested, disputed, cancelled) are left untouched. */
export async function extendClaimDeadline(ctx: Ctx, declarationId: string, newDeadline: Date, reason: string) {
  requireManage(ctx);
  if (ctx.role !== "ADMIN") throw new Error("Only an Admin can extend a dividend claim deadline.");
  if (!reason.trim()) throw new Error("A reason is required to extend a claim deadline.");
  const declaration = await db.surplusDeclaration.findUniqueOrThrow({ where: { id: declarationId, ...orgScope(ctx) } });
  if (declaration.status !== "APPROVED") throw new Error("Only an approved declaration has a claim deadline to extend.");
  if (!declaration.claimDeadline) throw new Error("This declaration has no claim deadline (it uses automatic bank payment).");
  if (!(newDeadline > new Date())) throw new Error("The new claim deadline must be in the future.");

  const before = declaration.claimDeadline;
  await db.$transaction(async (tx) => {
    await tx.surplusDeclaration.update({ where: { id: declarationId, ...orgScope(ctx) }, data: { claimDeadline: newDeadline } });
    await tx.dividendClaim.updateMany({
      where: { declarationId, status: "AWAITING_CLAIM", ...orgScope(ctx) },
      data: { claimDeadline: newDeadline },
    });
    await tx.dividendClaim.updateMany({
      where: { declarationId, status: "EXPIRED_UNCLAIMED", ...orgScope(ctx) },
      data: { claimDeadline: newDeadline, status: "AWAITING_CLAIM" },
    });
  });

  await logAudit(ctx, {
    action: "DIVIDEND_CLAIM_DEADLINE_EXTENDED",
    entityType: "SurplusDeclaration",
    entityId: declarationId,
    before: { claimDeadline: before },
    after: { claimDeadline: newDeadline, reason: reason.trim() },
  });

  const reopened = await db.dividendClaim.findMany({ where: { declarationId, status: "AWAITING_CLAIM", ...orgScope(ctx) }, select: { memberId: true } });
  for (const { memberId } of reopened) {
    await notifyMember(memberId, {
      category: "DIVIDEND_CLAIM_REMINDER",
      title: `${declaration.year} dividend claim deadline extended`,
      body: `The claim deadline for your ${declaration.year} dividend has been extended to ${newDeadline.toDateString()}. Claim it in My Dividends.`,
      linkHref: "/me/dividends",
    });
  }

  return db.surplusDeclaration.findUniqueOrThrow({ where: { id: declarationId, ...orgScope(ctx) } });
}

export interface SweepAllResult extends ReminderExpiryResult {
  declarationsChecked: number;
}

/** The unattended counterpart to processDueRemindersAndExpiry() above — loops over every
 * APPROVED declaration with a claim deadline set, instead of requiring a staff member to pick
 * one. Called by both the in-process scheduler (src/lib/scheduler.ts) and the protected
 * /api/cron/dividend-sweep route, so coopms has exactly one place this logic lives regardless of
 * which trigger ends up running it on a given host. Never throws on a single declaration's
 * failure — logs it and keeps going, so one bad declaration can't block the rest of the sweep. */
export async function runAllDueRemindersAndExpiry(): Promise<SweepAllResult> {
  const declarations = await db.surplusDeclaration.findMany({
    where: { status: "APPROVED", claimDeadline: { not: null } },
    select: { id: true },
  });

  let remindersSent = 0;
  let expired = 0;
  for (const d of declarations) {
    try {
      const result = await sweepDeclaration(SYSTEM_CTX, d.id);
      remindersSent += result.remindersSent;
      expired += result.expired;
    } catch (err) {
      console.error(`[dividend sweep] declaration ${d.id} failed:`, err);
    }
  }

  if (remindersSent > 0 || expired > 0) {
    const adminIds = await activeStaffUserIds("dividend.manage");
    await notifyMany(adminIds, {
      category: "DIVIDEND_SWEEP_SUMMARY",
      title: "Automatic dividend sweep completed",
      body: `Checked ${declarations.length} declaration(s): ${remindersSent} reminder(s) sent, ${expired} claim(s) expired to unclaimed.`,
      linkHref: "/dividends",
    });
  }

  return { declarationsChecked: declarations.length, remindersSent, expired };
}
