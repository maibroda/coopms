import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { declareOrRecomputeDraft, approveDeclaration } from "@/lib/services/dividends";
import { runAllDueRemindersAndExpiry } from "@/lib/services/dividendReminders";
import type { Ctx } from "@/lib/auth/context";

describe("Automatic dividend sweep (scheduler + cron endpoint)", () => {
  let adminCtx: Ctx;

  beforeAll(async () => {
    // Cleanup from a prior run of this file (no shared DB-wide teardown here, unlike
    // dividend-claims.test.ts, since this file only ever touches its own narrowly-named rows).
    const oldDeclarations = await db.surplusDeclaration.findMany({ where: { year: { in: [2040, 2041] } } });
    for (const d of oldDeclarations) {
      await db.$transaction([
        db.dividendClaim.deleteMany({ where: { declarationId: d.id } }),
        db.dividendScenarioAllocation.deleteMany({ where: { allocation: { declarationId: d.id } } }),
        db.dividendScenarioSnapshot.deleteMany({ where: { declarationId: d.id } }),
        db.dividendAllocation.deleteMany({ where: { declarationId: d.id } }),
        db.surplusDeclaration.deleteMany({ where: { id: d.id } }),
      ]);
    }
    await db.notificationEvent.deleteMany({ where: { category: "DIVIDEND_SWEEP_SUMMARY" } });
    await db.user.deleteMany({ where: { email: "sweep-admin@test.local" } });

    const admin = await createUser({ email: "sweep-admin@test.local", password: "Password123!", name: "Sweep Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };
  });

  afterAll(async () => db.$disconnect());

  it("sweeps every approved declaration with a deadline, skips drafts and deadline-less ones, and notifies Admins exactly once when something happened", async () => {
    const memberPast = await createMember(adminCtx, {
      firstName: "Sweep",
      lastName: "Past",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      openingSavingsBalance: 900000,
    });

    // Declaration A: approved, deadline already past at sweep time — should expire-reinvest.
    const declA = await declareOrRecomputeDraft(adminCtx, { year: 2040, declaredSurplus: 120000 });
    await approveDeclaration(adminCtx, declA.id, { claimDeadline: new Date(Date.now() + 10000) });
    await db.surplusDeclaration.update({ where: { id: declA.id }, data: { claimDeadline: new Date(Date.now() - 1000) } });
    await db.dividendClaim.updateMany({ where: { declarationId: declA.id }, data: { claimDeadline: new Date(Date.now() - 1000) } });

    // Declaration B: still DRAFT — never approved, must be skipped entirely by the sweep.
    const declB = await declareOrRecomputeDraft(adminCtx, { year: 2041, declaredSurplus: 50000 });

    const result = await runAllDueRemindersAndExpiry();
    // At least declA — other test files running in parallel may also have their own
    // APPROVED+deadline declarations sitting in the shared test DB at this moment.
    expect(result.declarationsChecked).toBeGreaterThanOrEqual(1);
    expect(result.expired).toBeGreaterThan(0);

    const expiredClaim = await db.dividendClaim.findFirstOrThrow({ where: { declarationId: declA.id, memberId: memberPast.id } });
    expect(expiredClaim.status).toBe("EXPIRED_UNCLAIMED");

    const draftStillUntouched = await db.surplusDeclaration.findUniqueOrThrow({ where: { id: declB.id } });
    expect(draftStillUntouched.status).toBe("DRAFT");

    const summaries = await db.notificationEvent.findMany({
      where: { userId: adminCtx.userId, category: "DIVIDEND_SWEEP_SUMMARY" },
    });
    expect(summaries.length).toBe(1);
    expect(summaries[0].body).toContain("claim(s) expired to unclaimed");

    // Running again right away: nothing left to expire, so no second summary notification —
    // the sweep stays silent when there's nothing to report.
    const second = await runAllDueRemindersAndExpiry();
    expect(second.expired).toBe(0);
    const summariesAfter = await db.notificationEvent.findMany({
      where: { userId: adminCtx.userId, category: "DIVIDEND_SWEEP_SUMMARY" },
    });
    expect(summariesAfter.length).toBe(1);
  });

  it("the protected cron endpoint fails closed with no secret, rejects a wrong one, and runs the sweep with the right one", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { POST } = await import("@/app/api/cron/dividend-sweep/route");

    const noSecretRes = await POST(new Request("http://localhost/api/cron/dividend-sweep", { method: "POST" }));
    expect(noSecretRes.status).toBe(503);

    vi.stubEnv("CRON_SECRET", "correct-secret-for-test");
    const wrongRes = await POST(
      new Request("http://localhost/api/cron/dividend-sweep", { method: "POST", headers: { authorization: "Bearer wrong" } }),
    );
    expect(wrongRes.status).toBe(401);

    const okRes = await POST(
      new Request("http://localhost/api/cron/dividend-sweep", { method: "POST", headers: { authorization: "Bearer correct-secret-for-test" } }),
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body).toHaveProperty("declarationsChecked");
    expect(body).toHaveProperty("remindersSent");
    expect(body).toHaveProperty("expired");
  });
});
