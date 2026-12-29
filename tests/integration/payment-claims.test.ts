import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { submitPaymentClaim, confirmPaymentClaim, rejectPaymentClaim, listPaymentClaims } from "@/lib/services/paymentClaims";
import type { Ctx } from "@/lib/auth/context";

describe("Payment Claims history", () => {
  let adminCtx: Ctx;
  let memberCtx: Ctx;

  beforeAll(async () => {
    await db.$transaction([
      db.paymentClaim.deleteMany({ where: { reference: { startsWith: "PCLAIM-" } } }),
      db.user.deleteMany({ where: { email: { contains: "paymentclaims-" } } }),
      db.member.deleteMany({ where: { membershipNumber: { startsWith: "PCLM" } } }),
    ]);

    const admin = await createUser({ email: "paymentclaims-admin@test.local", password: "Password123!", name: "Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    const member = await createMember(adminCtx, {
      membershipNumber: "PCLM-A",
      firstName: "Claim",
      lastName: "Tester",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
    });
    const memberUser = await createUser({
      email: "paymentclaims-member@test.local",
      password: "Password123!",
      name: member.fullName,
      role: "MEMBER",
      memberId: member.id,
    });
    memberCtx = { userId: memberUser.id, role: "MEMBER", name: member.fullName, email: memberUser.email, memberId: member.id };
  }, 60000);

  afterAll(async () => {
    await db.$disconnect();
  });

  it("listPaymentClaims returns claims of every status, not just pending, with the reviewer's name resolved", async () => {
    const toConfirm = await submitPaymentClaim(memberCtx, {
      target: "SAVINGS",
      amount: 5000,
      paidOn: "2026-01-15",
      reference: "PCLAIM-CONFIRM",
    });
    const toReject = await submitPaymentClaim(memberCtx, {
      target: "SAVINGS",
      amount: 3000,
      paidOn: "2026-01-16",
      reference: "PCLAIM-REJECT",
    });
    await confirmPaymentClaim(adminCtx, toConfirm.id);
    await rejectPaymentClaim(adminCtx, toReject.id, "Could not match a bank transaction.");

    const claims = await listPaymentClaims(adminCtx, { take: 500 });
    const confirmed = claims.find((c) => c.id === toConfirm.id);
    const rejected = claims.find((c) => c.id === toReject.id);

    expect(confirmed?.status).toBe("CONFIRMED");
    expect(confirmed?.reviewerName).toBe(adminCtx.name);
    expect(rejected?.status).toBe("REJECTED");
    expect(rejected?.rejectionReason).toBe("Could not match a bank transaction.");
    expect(rejected?.reviewerName).toBe(adminCtx.name);
  });

  it("listPaymentClaims refuses a role without payments.manage", async () => {
    await expect(listPaymentClaims(memberCtx, { take: 10 })).rejects.toThrow();
  });
});
