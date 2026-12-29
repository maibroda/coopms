"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Menu,
  X,
  Landmark,
  LayoutDashboard,
  CheckCircle2,
  Users,
  HandCoins,
  ShoppingBag,
  CalendarClock,
  BarChart3,
  PiggyBank,
  ScrollText,
  Settings,
  Plug,
  FileText,
  MessageCircle,
  BookOpen,
  Mail,
  Receipt,
  Building2,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavItem, NavIcon } from "@/lib/nav";

const ICONS: Record<NavIcon, LucideIcon> = {
  LayoutDashboard,
  CheckCircle2,
  Users,
  HandCoins,
  ShoppingBag,
  CalendarClock,
  BarChart3,
  PiggyBank,
  ScrollText,
  Settings,
  Plug,
  FileText,
  MessageCircle,
  BookOpen,
  Mail,
  Receipt,
  Building2,
  UserCog,
};

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const path = usePathname();
  const isActive = (href: string) => path === href || path.startsWith(href + "/");
  return (
    <nav className="space-y-0.5 pb-8">
      {items.map((i) => {
        const active = isActive(i.href);
        const Icon = ICONS[i.icon];
        return (
          <div key={i.href}>
            <Link
              href={i.href}
              onClick={onNavigate}
              className={cn(
                "group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 transition-colors hover:bg-white/10 hover:text-white",
                active && "bg-white/10 font-medium text-white",
              )}
            >
              <span
                className={cn(
                  "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-emerald-400 opacity-0 transition-opacity",
                  active && "opacity-100",
                )}
              />
              <Icon className={cn("h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-emerald-300", active && "text-emerald-300")} />
              {i.label}
            </Link>
            {i.children && i.children.length > 0 && (
              <div className="ml-6 mt-0.5 space-y-0.5 border-l border-white/10 pl-2">
                {i.children.map((c) => {
                  const childActive = isActive(c.href);
                  const ChildIcon = ICONS[c.icon];
                  return (
                    <Link
                      key={c.href}
                      href={c.href}
                      onClick={onNavigate}
                      className={cn(
                        "group relative flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-slate-400 transition-colors hover:bg-white/10 hover:text-white",
                        childActive && "bg-white/10 font-medium text-white",
                      )}
                    >
                      <ChildIcon className={cn("h-3.5 w-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-emerald-300", childActive && "text-emerald-300")} />
                      {c.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function Sidebar({ items, orgName }: { items: NavItem[]; orgName: string }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <>
      <button
        className="no-print fixed left-3 top-3 z-40 rounded-lg bg-slate-900 p-2 text-white shadow-lift lg:hidden"
        onClick={() => setMobileOpen(true)}
        aria-label="Open menu"
      >
        <Menu className="h-5 w-5" />
      </button>

      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto bg-gradient-to-b from-slate-900 via-slate-900 to-emerald-950 px-3 py-4 lg:flex">
        <div className="mb-5 flex items-center gap-2.5 px-2 text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 ring-1 ring-emerald-400/30">
            <Landmark className="h-[18px] w-[18px] text-emerald-300" />
          </span>
          <span className="text-sm font-semibold leading-tight">{orgName}</span>
        </div>
        <NavList items={items} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col overflow-y-auto bg-gradient-to-b from-slate-900 via-slate-900 to-emerald-950 px-3 py-4">
            <div className="mb-5 flex items-center justify-between px-2 text-white">
              <span className="flex items-center gap-2.5 text-sm font-semibold">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 ring-1 ring-emerald-400/30">
                  <Landmark className="h-[18px] w-[18px] text-emerald-300" />
                </span>
                {orgName}
              </span>
              <button onClick={() => setMobileOpen(false)} aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <NavList items={items} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}
    </>
  );
}
