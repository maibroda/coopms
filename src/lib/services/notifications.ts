import { db } from "@/lib/db";
import { paginate, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { sendEmail, type SendResult } from "@/lib/email";
import { sendSms } from "@/lib/sms";
import type { Ctx } from "@/lib/auth/context";
import type { NotificationCategory } from "@prisma/client";
import { ROLE_PERMISSIONS, can, ForbiddenError, type Permission, type Role } from "@/lib/auth/permissions";

type NotifyInput = { category: NotificationCategory; title: string; body: string; linkHref?: string };

async function recordDelivery(channel: "EMAIL" | "SMS", target: string, category: NotificationCategory, recipient: { memberId?: string; userId?: string }, result: SendResult) {
  await db.notificationDelivery.create({
    data: {
      channel,
      target,
      category,
      status: result.status === "sent" ? "SENT" : result.status === "skipped" ? "SKIPPED" : "FAILED",
      providerId: result.providerId ?? null,
      error: result.error ?? null,
      memberId: recipient.memberId ?? null,
      userId: recipient.userId ?? null,
    },
  });
}

/** Fire-and-forget: a notification failing to send — in-app, email or SMS — is never allowed to
 * roll back the money-moving action that triggered it, so callers should not await this inside a
 * transaction that must not fail on its account. */
export async function notify(userId: string, input: NotifyInput) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  await db.notificationEvent.create({
    data: { userId, category: input.category, title: input.title, body: input.body, linkHref: input.linkHref ?? null },
  });
  if (user?.email) {
    const result = await sendEmail({ to: user.email, subject: input.title, text: input.body });
    await recordDelivery("EMAIL", user.email, input.category, { userId }, result);
  }
}

/** Every active User whose role carries the given permission — used to fan a staff-facing
 * notification out via notifyMany() without hardcoding which roles currently hold it. */
export async function activeStaffUserIds(permission: Permission): Promise<string[]> {
  const roles = (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((r) => ROLE_PERMISSIONS[r].includes(permission));
  const users = await db.user.findMany({ where: { role: { in: roles }, status: "ACTIVE" }, select: { id: true } });
  return users.map((u) => u.id);
}

export async function notifyMany(userIds: string[], input: NotifyInput) {
  if (userIds.length === 0) return;
  await db.notificationEvent.createMany({
    data: userIds.map((userId) => ({ userId, category: input.category, title: input.title, body: input.body, linkHref: input.linkHref ?? null })),
  });
  const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } });
  await Promise.all(
    users.map(async (u) => {
      if (!u.email) return;
      const result = await sendEmail({ to: u.email, subject: input.title, text: input.body });
      await recordDelivery("EMAIL", u.email, input.category, { userId: u.id }, result);
    }),
  );
}

/** For events about a specific Member rather than a staff User. Reaches the member directly via
 * their own stored email/phone regardless of whether they've ever activated a login — closing the
 * gap where an unactivated member got nothing at all. Still writes the in-app NotificationEvent
 * too, when a linked User exists, so the bell keeps working exactly as before for members who do
 * log in. */
export async function notifyMember(memberId: string, input: NotifyInput) {
  const member = await db.member.findUnique({
    where: { id: memberId },
    select: { email: true, phone: true, user: { select: { id: true } } },
  });
  if (!member) return;

  if (member.user) {
    await db.notificationEvent.create({
      data: { userId: member.user.id, category: input.category, title: input.title, body: input.body, linkHref: input.linkHref ?? null },
    });
  }

  const [emailResult, smsResult] = await Promise.all([
    member.email ? sendEmail({ to: member.email, subject: input.title, text: input.body }) : null,
    member.phone ? sendSms({ to: member.phone, message: `${input.title}: ${input.body}` }) : null,
  ]);
  if (member.email && emailResult) await recordDelivery("EMAIL", member.email, input.category, { memberId }, emailResult);
  if (member.phone && smsResult) await recordDelivery("SMS", member.phone, input.category, { memberId }, smsResult);
}

export async function listMine(ctx: Ctx, opts: { page: number; pageSize?: number }) {
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  const [items, total] = await Promise.all([
    db.notificationEvent.findMany({
      where: { userId: ctx.userId },
      orderBy: { createdAt: "desc" },
      skip: (opts.page - 1) * pageSize,
      take: pageSize,
    }),
    db.notificationEvent.count({ where: { userId: ctx.userId } }),
  ]);
  return paginate(items, total, opts.page, pageSize);
}

export async function unreadCount(ctx: Ctx): Promise<number> {
  return db.notificationEvent.count({ where: { userId: ctx.userId, readAt: null } });
}

export async function markRead(ctx: Ctx, id: string) {
  await db.notificationEvent.updateMany({ where: { id, userId: ctx.userId, readAt: null }, data: { readAt: new Date() } });
}

export async function markAllRead(ctx: Ctx) {
  await db.notificationEvent.updateMany({ where: { userId: ctx.userId, readAt: null }, data: { readAt: new Date() } });
}

/** Every outbound email/SMS attempt — sent, skipped (provider not configured) or failed, with the
 * provider's own error message. Staff-facing oversight of delivery, same gate as the Audit Log:
 * a notification failing to send never blocks the action that triggered it (see `notify` above),
 * so this is the only way to see it happened at all.
 *
 * `memberId`/`userId` carry no Prisma relation (NotificationDelivery has no DB-level foreign key
 * to either), so recipient names are resolved here with two follow-up lookups instead of an
 * `include`. */
export async function listNotificationDeliveries(ctx: Ctx, opts: { take?: number } = {}) {
  if (!can(ctx.role, "audit.view")) throw new ForbiddenError("audit.view");
  const deliveries = await db.notificationDelivery.findMany({
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 200,
  });

  const memberIds = [...new Set(deliveries.map((d) => d.memberId).filter((id): id is string => id != null))];
  const userIds = [...new Set(deliveries.map((d) => d.userId).filter((id): id is string => id != null))];
  const [members, users] = await Promise.all([
    memberIds.length ? db.member.findMany({ where: { id: { in: memberIds } }, select: { id: true, fullName: true } }) : [],
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
  ]);
  const memberName = new Map(members.map((m) => [m.id, m.fullName]));
  const userName = new Map(users.map((u) => [u.id, u.name]));

  return deliveries.map((d) => ({
    ...d,
    recipientName: (d.memberId ? memberName.get(d.memberId) : undefined) ?? (d.userId ? userName.get(d.userId) : undefined) ?? null,
  }));
}
