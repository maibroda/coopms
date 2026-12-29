import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser, authenticate } from "@/lib/services/auth";
import { listStaffUsers, createStaffUser, setStaffUserStatus } from "@/lib/services/users";
import type { Ctx } from "@/lib/auth/context";

describe("Staff Users management", () => {
  let adminCtx: Ctx;
  let treasurerCtx: Ctx;

  beforeAll(async () => {
    await db.user.deleteMany({ where: { email: { contains: "staffusers-" } } });

    const admin = await createUser({ email: "staffusers-admin@test.local", password: "Password123!", name: "SU Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    const treasurer = await createUser({
      email: "staffusers-treasurer@test.local",
      password: "Password123!",
      name: "SU Treasurer",
      role: "TREASURER",
    });
    treasurerCtx = { userId: treasurer.id, role: "TREASURER", name: treasurer.name, email: treasurer.email };
  }, 60000);

  afterAll(async () => {
    await db.$disconnect();
  });

  describe("createStaffUser", () => {
    it("refuses a role without users.manage", async () => {
      await expect(
        createStaffUser(treasurerCtx, { email: "staffusers-x@test.local", password: "Password123!", name: "X", role: "SECRETARY" }),
      ).rejects.toThrow();
    });

    it("refuses a password under 8 characters", async () => {
      await expect(
        createStaffUser(adminCtx, { email: "staffusers-short@test.local", password: "short", name: "Short Pw", role: "SECRETARY" }),
      ).rejects.toThrow(/at least 8 characters/i);
    });

    it("refuses MEMBER as a role", async () => {
      await expect(
        createStaffUser(adminCtx, { email: "staffusers-member@test.local", password: "Password123!", name: "Not Staff", role: "MEMBER" }),
      ).rejects.toThrow(/staff role/i);
    });

    it("refuses a duplicate email", async () => {
      await createStaffUser(adminCtx, { email: "staffusers-dupe@test.local", password: "Password123!", name: "First", role: "SECRETARY" });
      await expect(
        createStaffUser(adminCtx, { email: "staffusers-dupe@test.local", password: "Password123!", name: "Second", role: "AUDITOR" }),
      ).rejects.toThrow(/already exists/i);
    });

    it("creates a staff account with the given role and logs STAFF_USER_CREATED", async () => {
      const user = await createStaffUser(adminCtx, {
        email: "staffusers-new@test.local",
        password: "Password123!",
        name: "New Secretary",
        role: "SECRETARY",
      });

      expect(user.role).toBe("SECRETARY");
      expect(user.status).toBe("ACTIVE");
      expect(user.email).toBe("staffusers-new@test.local");

      const audit = await db.auditLog.findFirst({ where: { entityType: "User", entityId: user.id, action: "STAFF_USER_CREATED" } });
      expect(audit).not.toBeNull();
    });
  });

  describe("listStaffUsers", () => {
    it("refuses a role without users.manage", async () => {
      await expect(listStaffUsers(treasurerCtx)).rejects.toThrow();
    });

    it("includes staff accounts and excludes MEMBER accounts", async () => {
      const member = await createUser({
        email: "staffusers-member-acct@test.local",
        password: "Password123!",
        name: "A Member",
        role: "MEMBER",
      });
      const users = await listStaffUsers(adminCtx);

      expect(users.some((u) => u.email === "staffusers-admin@test.local")).toBe(true);
      expect(users.some((u) => u.email === "staffusers-treasurer@test.local")).toBe(true);
      expect(users.some((u) => u.id === member.id)).toBe(false);
    });
  });

  describe("setStaffUserStatus", () => {
    it("refuses a role without users.manage", async () => {
      await expect(setStaffUserStatus(treasurerCtx, adminCtx.userId, "INACTIVE")).rejects.toThrow();
    });

    it("refuses changing your own account's status", async () => {
      await expect(setStaffUserStatus(adminCtx, adminCtx.userId, "INACTIVE")).rejects.toThrow(/own account/i);
    });

    it("deactivates and reactivates a staff account, logging each change", async () => {
      const target = await createStaffUser(adminCtx, {
        email: "staffusers-toggle@test.local",
        password: "Password123!",
        name: "Toggle Me",
        role: "AUDITOR",
      });

      const deactivated = await setStaffUserStatus(adminCtx, target.id, "INACTIVE");
      expect(deactivated.status).toBe("INACTIVE");
      const deactivateAudit = await db.auditLog.findFirst({
        where: { entityType: "User", entityId: target.id, action: "STAFF_USER_DEACTIVATED" },
      });
      expect(deactivateAudit).not.toBeNull();

      const reactivated = await setStaffUserStatus(adminCtx, target.id, "ACTIVE");
      expect(reactivated.status).toBe("ACTIVE");
      const reactivateAudit = await db.auditLog.findFirst({
        where: { entityType: "User", entityId: target.id, action: "STAFF_USER_REACTIVATED" },
      });
      expect(reactivateAudit).not.toBeNull();
    });

    it("a deactivated account can no longer authenticate", async () => {
      const target = await createStaffUser(adminCtx, {
        email: "staffusers-locked@test.local",
        password: "Password123!",
        name: "Locked Out",
        role: "SECRETARY",
      });
      await setStaffUserStatus(adminCtx, target.id, "INACTIVE");

      await expect(authenticate("staffusers-locked@test.local", "Password123!")).rejects.toThrow(/invalid email or password/i);
    });
  });
});
