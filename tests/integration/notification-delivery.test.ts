import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember } from "@/lib/services/members";
import { notify, notifyMember, listNotificationDeliveries, retryNotificationDelivery } from "@/lib/services/notifications";
import { normalizeNigerianPhone } from "@/lib/sms";
import type { Ctx } from "@/lib/auth/context";

describe("Notification delivery (email/SMS scaffolding)", () => {
  let adminCtx: Ctx;
  let memberWithLoginId: string;
  let userWithLoginId: string;
  let memberNoLoginId: string;

  beforeAll(async () => {
    await db.$transaction([
      db.notificationDelivery.deleteMany(),
      db.notificationEvent.deleteMany(),
      db.user.deleteMany({ where: { email: { contains: "notifdelivery-" } } }),
      db.member.deleteMany({ where: { membershipNumber: { startsWith: "NOTD" } } }),
    ]);

    const admin = await createUser({ email: "notifdelivery-admin@test.local", password: "Password123!", name: "Admin", role: "ADMIN" });
    adminCtx = { userId: admin.id, role: "ADMIN", name: admin.name, email: admin.email };

    const memberWithLogin = await createMember(adminCtx, {
      membershipNumber: "NOTD-A",
      firstName: "Has",
      lastName: "Login",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      email: "notifdelivery-member-a@test.local",
      phone: "08031234567",
    });
    memberWithLoginId = memberWithLogin.id;
    const user = await createUser({
      email: "notifdelivery-member-a@test.local",
      password: "Password123!",
      name: memberWithLogin.fullName,
      role: "MEMBER",
      memberId: memberWithLogin.id,
    });
    userWithLoginId = user.id;

    const memberNoLogin = await createMember(adminCtx, {
      membershipNumber: "NOTD-B",
      firstName: "No",
      lastName: "Login",
      gender: "OTHER",
      houseAddress: "Test address",
      region: "LAGOS",
      nextOfKinName: "Test Kin",
      nextOfKinAddress: "Test address",
      nextOfKinPhone: "08000000000",
      dateJoined: "2020-01-01",
      monthlyContribution: 5000,
      email: "notifdelivery-member-b@test.local",
      phone: "08049876543",
    });
    memberNoLoginId = memberNoLogin.id;
  }, 60000);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("normalizeNigerianPhone handles local, international and bare-digit forms, and rejects garbage", () => {
    expect(normalizeNigerianPhone("08031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("+2348031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("2348031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("8031234567")).toBe("2348031234567");
    expect(normalizeNigerianPhone("12345")).toBeNull();
  });

  it("with no provider keys configured, notifyMember skips email/SMS cleanly and logs SKIPPED — no throw, no block", async () => {
    await expect(
      notifyMember(memberNoLoginId, { category: "DIVIDEND_DECLARED", title: "Test", body: "Body text" }),
    ).resolves.toBeUndefined();

    const deliveries = await db.notificationDelivery.findMany({ where: { memberId: memberNoLoginId }, orderBy: { channel: "asc" } });
    expect(deliveries).toHaveLength(2);
    expect(deliveries.every((d) => d.status === "SKIPPED")).toBe(true);
    expect(deliveries.map((d) => d.channel).sort()).toEqual(["EMAIL", "SMS"]);
  });

  it("a member with no linked login still gets email/SMS delivery attempts (the gap this closes) — just no in-app NotificationEvent", async () => {
    const eventCountBefore = await db.notificationEvent.count();
    await notifyMember(memberNoLoginId, { category: "COMPLAINT_RESOLVED", title: "Resolved", body: "Your complaint was resolved." });
    const deliveries = await db.notificationDelivery.findMany({ where: { memberId: memberNoLoginId, category: "COMPLAINT_RESOLVED" } });
    expect(deliveries.length).toBe(2);
    // No User exists for this member at all, so there is no linked userId an in-app event could attach to.
    const eventCountAfter = await db.notificationEvent.count();
    expect(eventCountAfter).toBe(eventCountBefore);
  });

  it("a member with a linked login still gets the in-app NotificationEvent, in addition to delivery attempts", async () => {
    await notifyMember(memberWithLoginId, { category: "DIVIDEND_PAYMENT_CONFIRMATION", title: "Paid", body: "Your dividend was paid." });
    const events = await db.notificationEvent.findMany({ where: { userId: userWithLoginId, category: "DIVIDEND_PAYMENT_CONFIRMATION" } });
    expect(events.length).toBeGreaterThan(0);
    const deliveries = await db.notificationDelivery.findMany({ where: { memberId: memberWithLoginId, category: "DIVIDEND_PAYMENT_CONFIRMATION" } });
    expect(deliveries).toHaveLength(2);
  });

  it("with Resend/Termii configured, a successful send is recorded as SENT with the provider's message id", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "Cooperative <notifications@test.local>");
    vi.stubEnv("TERMII_API_KEY", "test-key");
    vi.stubEnv("TERMII_SENDER_ID", "Coop");

    const fetchSpy = vi.spyOn(global, "fetch").mockImplementation(async (url) => {
      const href = String(url);
      if (href.includes("resend.com")) {
        return new Response(JSON.stringify({ id: "resend-msg-1" }), { status: 200 });
      }
      if (href.includes("termii.com")) {
        return new Response(JSON.stringify({ message_id: "termii-msg-1" }), { status: 200 });
      }
      throw new Error(`Unexpected fetch to ${href}`);
    });

    await notifyMember(memberWithLoginId, { category: "DIVIDEND_CLAIM_REMINDER", title: "Reminder", body: "Claim your dividend." });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const deliveries = await db.notificationDelivery.findMany({ where: { memberId: memberWithLoginId, category: "DIVIDEND_CLAIM_REMINDER" } });
    expect(deliveries).toHaveLength(2);
    expect(deliveries.every((d) => d.status === "SENT")).toBe(true);
    const email = deliveries.find((d) => d.channel === "EMAIL");
    const sms = deliveries.find((d) => d.channel === "SMS");
    expect(email?.providerId).toBe("resend-msg-1");
    expect(sms?.providerId).toBe("termii-msg-1");
  });

  it("a provider error response is recorded as FAILED with the provider's error message, and never throws", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "Cooperative <notifications@test.local>");
    vi.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ message: "Invalid from address" }), { status: 422 }));

    await expect(
      notifyMember(memberWithLoginId, { category: "DIVIDEND_PAYMENT_FAILED", title: "Failed", body: "Payment failed." }),
    ).resolves.toBeUndefined();

    const delivery = await db.notificationDelivery.findFirst({
      where: { memberId: memberWithLoginId, category: "DIVIDEND_PAYMENT_FAILED", channel: "EMAIL" },
      orderBy: { createdAt: "desc" },
    });
    expect(delivery?.status).toBe("FAILED");
    expect(delivery?.error).toBe("Invalid from address");
  });

  it("a staff User also gets an email copy via notify(), keyed by their own User.email", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "Cooperative <notifications@test.local>");
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "resend-msg-2" }), { status: 200 }));

    await notify(adminCtx.userId, { category: "DIVIDEND_DECLARED", title: "Staff copy", body: "FYI" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const delivery = await db.notificationDelivery.findFirst({ where: { userId: adminCtx.userId, category: "DIVIDEND_DECLARED" } });
    expect(delivery?.status).toBe("SENT");
    expect(delivery?.target).toBe(adminCtx.email);
  });

  it("listNotificationDeliveries resolves the recipient's name for both a member delivery and a staff-user delivery", async () => {
    await notifyMember(memberNoLoginId, { category: "DIVIDEND_DECLARED", title: "Test", body: "Body text" });
    await notify(adminCtx.userId, { category: "DIVIDEND_DECLARED", title: "Staff copy", body: "FYI" });

    const deliveries = await listNotificationDeliveries(adminCtx, { take: 500 });
    const memberDelivery = deliveries.find((d) => d.memberId === memberNoLoginId);
    const userDelivery = deliveries.find((d) => d.userId === adminCtx.userId);
    expect(memberDelivery?.recipientName).toBe("No Login");
    expect(userDelivery?.recipientName).toBe(adminCtx.name);
  });

  it("listNotificationDeliveries refuses a role without audit.view", async () => {
    const memberCtx: Ctx = { userId: userWithLoginId, role: "MEMBER", name: "Has Login", email: "notifdelivery-member-a@test.local" };
    await expect(listNotificationDeliveries(memberCtx, { take: 10 })).rejects.toThrow();
  });

  it("retryNotificationDelivery re-sends a FAILED delivery's stored content and records a new SENT row linked via retryOfId", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM", "Cooperative <notifications@test.local>");
    vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ message: "Invalid from address" }), { status: 422 }));

    await notifyMember(memberWithLoginId, { category: "DIVIDEND_PAYMENT_FAILED", title: "Retry me", body: "First attempt fails." });
    const failed = await db.notificationDelivery.findFirstOrThrow({
      where: { memberId: memberWithLoginId, category: "DIVIDEND_PAYMENT_FAILED", channel: "EMAIL", status: "FAILED" },
      orderBy: { createdAt: "desc" },
    });

    vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ id: "resend-retry-1" }), { status: 200 }));
    await retryNotificationDelivery(adminCtx, failed.id);

    const retryRow = await db.notificationDelivery.findFirstOrThrow({ where: { retryOfId: failed.id } });
    expect(retryRow.status).toBe("SENT");
    expect(retryRow.title).toBe("Retry me");
    expect(retryRow.body).toBe("First attempt fails.");
    expect(retryRow.memberId).toBe(memberWithLoginId);
    expect(retryRow.providerId).toBe("resend-retry-1");

    const untouchedOriginal = await db.notificationDelivery.findUniqueOrThrow({ where: { id: failed.id } });
    expect(untouchedOriginal.status).toBe("FAILED");
  });

  it("retryNotificationDelivery refuses a role without settings.manage", async () => {
    const failed = await db.notificationDelivery.create({
      data: { channel: "EMAIL", target: "x@test.local", category: "DIVIDEND_DECLARED", status: "FAILED", title: "T", body: "B" },
    });
    const treasurerCtx: Ctx = { userId: adminCtx.userId, role: "TREASURER", name: "Treasurer", email: "t@test.local" };
    await expect(retryNotificationDelivery(treasurerCtx, failed.id)).rejects.toThrow();
  });

  it("retryNotificationDelivery refuses a delivery that isn't FAILED, and one with no stored content", async () => {
    const sent = await db.notificationDelivery.create({
      data: { channel: "EMAIL", target: "x@test.local", category: "DIVIDEND_DECLARED", status: "SENT", title: "T", body: "B" },
    });
    await expect(retryNotificationDelivery(adminCtx, sent.id)).rejects.toThrow(/only a failed delivery/i);

    const noContent = await db.notificationDelivery.create({
      data: { channel: "EMAIL", target: "x@test.local", category: "DIVIDEND_DECLARED", status: "FAILED" },
    });
    await expect(retryNotificationDelivery(adminCtx, noContent.id)).rejects.toThrow(/no stored message content/i);
  });
});
