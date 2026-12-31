import { db } from "@/lib/db";
import { createUser } from "./auth";
import { logAudit } from "./auditLog";
import type { Ctx } from "@/lib/auth/context";
import { can, ForbiddenError, type Role } from "@/lib/auth/permissions";

function requirePerm(ctx: Ctx) {
  if (!can(ctx.role, "users.manage")) throw new ForbiddenError("users.manage");
}

function orgScope(ctx: Ctx | undefined): { organizationId: string } | Record<string, never> {
  return ctx?.organizationId ? { organizationId: ctx.organizationId } : {};
}

/** Staff logins only — a Member's own account is created through the self-activation flow
 * (`activateMemberAccount`), not here. */
const STAFF_ROLES: Role[] = ["ADMIN", "TREASURER", "SECRETARY", "COMMITTEE", "BRANCH_OFFICER", "AUDITOR"];

export async function listStaffUsers(ctx: Ctx) {
  requirePerm(ctx);
  return db.user.findMany({ where: { role: { in: STAFF_ROLES }, ...orgScope(ctx) }, orderBy: { name: "asc" } });
}

export interface CreateStaffUserInput {
  email: string;
  password: string;
  name: string;
  role: Role;
}

export async function createStaffUser(ctx: Ctx, input: CreateStaffUserInput) {
  requirePerm(ctx);
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!name) throw new Error("Enter a name.");
  if (!email) throw new Error("Enter an email.");
  if (input.password.length < 8) throw new Error("Password must be at least 8 characters.");
  if (!STAFF_ROLES.includes(input.role)) throw new Error("That role isn't a staff role.");

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) throw new Error("An account with this email already exists.");

  const user = await createUser({ email, password: input.password, name, role: input.role, organizationId: ctx.organizationId });
  await logAudit(ctx, {
    action: "STAFF_USER_CREATED",
    entityType: "User",
    entityId: user.id,
    after: { email: user.email, name: user.name, role: user.role },
  });
  return user;
}

/** Suspends or restores a staff login. `authenticate()` already refuses anyone not ACTIVE, so
 * this has real teeth — it's the only lever, since there's no separate session store to revoke. */
export async function setStaffUserStatus(ctx: Ctx, userId: string, status: "ACTIVE" | "INACTIVE") {
  requirePerm(ctx);
  if (userId === ctx.userId) throw new Error("You can't change your own account's status.");
  const user = await db.user.findUniqueOrThrow({ where: { id: userId, ...orgScope(ctx) } });
  if (!STAFF_ROLES.includes(user.role)) throw new Error("That account isn't a staff login.");

  const updated = await db.user.update({ where: { id: userId, ...orgScope(ctx) }, data: { status } });
  await logAudit(ctx, {
    action: status === "ACTIVE" ? "STAFF_USER_REACTIVATED" : "STAFF_USER_DEACTIVATED",
    entityType: "User",
    entityId: userId,
    before: { status: user.status },
    after: { status },
  });
  return updated;
}
