"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/users";
import type { Role } from "@/lib/auth/permissions";

type V = Record<string, unknown>;

export async function createStaffUserAction(v: V) {
  return act(
    "users.manage",
    async (ctx) => {
      await svc.createStaffUser(ctx, {
        email: String(v.email ?? ""),
        password: String(v.password ?? ""),
        name: String(v.name ?? ""),
        role: (v.role as Role) ?? "SECRETARY",
      });
      return { message: "Staff account created." };
    },
    ["/settings/users"],
  );
}

export async function setStaffUserStatusAction(userId: string, status: "ACTIVE" | "INACTIVE") {
  return act(
    "users.manage",
    async (ctx) => {
      await svc.setStaffUserStatus(ctx, userId, status);
      return { message: status === "ACTIVE" ? "Account reactivated." : "Account deactivated." };
    },
    ["/settings/users"],
  );
}
