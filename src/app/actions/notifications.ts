"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/notifications";

export async function markNotificationReadAction(id: string) {
  return act(
    undefined,
    async (ctx) => {
      await svc.markRead(ctx, id);
    },
    ["/notifications"],
  );
}

export async function markAllNotificationsReadAction() {
  return act(
    undefined,
    async (ctx) => {
      await svc.markAllRead(ctx);
      return { message: "All notifications marked as read." };
    },
    ["/notifications"],
  );
}

export async function retryNotificationDeliveryAction(id: string) {
  return act(
    "settings.manage",
    async (ctx) => {
      await svc.retryNotificationDelivery(ctx, id);
      return { message: "Retried — delivered." };
    },
    ["/notification-log"],
  );
}
