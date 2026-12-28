"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { markNotificationReadAction, markAllNotificationsReadAction } from "@/app/actions/notifications";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fmtDate } from "@/lib/dates";

interface NotificationRow {
  id: string;
  title: string;
  body: string;
  linkHref: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export function NotificationList({ items }: { items: NotificationRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function markRead(id: string) {
    startTransition(async () => {
      await markNotificationReadAction(id);
      router.refresh();
    });
  }

  function markAllRead() {
    startTransition(async () => {
      await markAllNotificationsReadAction();
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" variant="outline" disabled={pending} onClick={markAllRead}>
          Mark all as read
        </Button>
      </div>
      <div className="space-y-2">
        {items.map((n) => (
          <Card key={n.id} className={n.readAt ? "opacity-70" : "border-primary/40"}>
            <div className="flex items-start justify-between gap-3 p-3">
              <div>
                <p className="text-sm font-medium">{n.title}</p>
                <p className="text-sm text-muted-foreground">{n.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">{fmtDate(n.createdAt)}</p>
                {n.linkHref && (
                  <Link
                    href={n.linkHref}
                    className="mt-1 inline-block text-xs text-primary underline"
                    onClick={() => !n.readAt && markRead(n.id)}
                  >
                    View →
                  </Link>
                )}
              </div>
              {!n.readAt && (
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => markRead(n.id)}>
                  Mark read
                </Button>
              )}
            </div>
          </Card>
        ))}
        {items.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No notifications yet.</p>}
      </div>
    </div>
  );
}
