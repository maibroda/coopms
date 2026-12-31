import Link from "next/link";
import { Bell, LogOut } from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { NAV, SELF_NAV, type NavItem } from "@/lib/nav";
import { getCachedSettings } from "@/lib/services/settings";
import { unreadCount } from "@/lib/services/notifications";
import { Sidebar } from "@/components/sidebar";
import { logoutAction } from "@/app/actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePage();
  const [settings, unread] = await Promise.all([getCachedSettings(ctx), unreadCount(ctx)]);
  const filterNav = (navItems: NavItem[]): NavItem[] =>
    navItems
      .filter((i) => can(ctx.role, i.perm))
      .map((i) => (i.children ? { ...i, children: i.children.filter((c) => can(ctx.role, c.perm)) } : i));
  const items = filterNav([...NAV, ...SELF_NAV]);

  return (
    <div className="min-h-screen">
      <Sidebar items={items} orgName={settings.orgName} />
      <div className="lg:pl-60">
        <header className="no-print sticky top-0 z-20 flex items-center justify-end gap-3 border-b bg-card/80 px-4 py-2.5 text-sm shadow-soft backdrop-blur-md">
          <Link href="/notifications" className="relative flex items-center rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
            <Bell className="h-4 w-4" />
            {unread > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>
          <span className="font-medium">{ctx.name}</span>
          <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-foreground">
            {ctx.role}
          </span>
          <form action={logoutAction}>
            <button
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              type="submit"
            >
              <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </form>
        </header>
        <main className="mx-auto max-w-[1400px] p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
