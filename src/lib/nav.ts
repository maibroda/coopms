import type { Permission } from "@/lib/auth/permissions";

export type NavIcon =
  | "LayoutDashboard"
  | "CheckCircle2"
  | "Users"
  | "HandCoins"
  | "ShoppingBag"
  | "CalendarClock"
  | "BarChart3"
  | "PiggyBank"
  | "ScrollText"
  | "Settings"
  | "Plug"
  | "FileText"
  | "MessageCircle"
  | "BookOpen"
  | "Mail"
  | "Receipt"
  | "Building2"
  | "UserCog";

export interface NavItem {
  href: string;
  label: string;
  perm: Permission;
  icon: NavIcon;
  /** Nested submenu — the remaining Asset Acquisition & Member Ownership submodules land here
   * as later phases ship, instead of being stubbed out empty now. */
  children?: NavItem[];
}

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", perm: "dashboard.view", icon: "LayoutDashboard" },
  { href: "/approvals", label: "Approvals", perm: "approvals.manage", icon: "CheckCircle2" },
  { href: "/payment-claims", label: "Payment Claims", perm: "payments.manage", icon: "Receipt" },
  { href: "/members", label: "Members", perm: "member.view", icon: "Users" },
  { href: "/loans", label: "Loans", perm: "loan.view", icon: "HandCoins" },
  { href: "/sales", label: "Product Sales", perm: "sale.view", icon: "ShoppingBag" },
  { href: "/schedule", label: "Deduction Schedule", perm: "schedule.view", icon: "CalendarClock" },
  { href: "/reports", label: "Reports", perm: "reports.view", icon: "BarChart3" },
  { href: "/dividends", label: "Dividends", perm: "dividend.view", icon: "PiggyBank" },
  { href: "/reports/ledger", label: "General Ledger", perm: "ledger.view", icon: "BookOpen" },
  {
    href: "/asset-acquisitions",
    label: "Asset Acquisition & Ownership",
    perm: "assetAcquisition.view",
    icon: "Building2",
    children: [
      { href: "/asset-acquisitions", label: "Asset Register", perm: "assetAcquisition.view", icon: "Building2" },
      { href: "/asset-acquisitions/new", label: "Asset Acquisition", perm: "assetAcquisition.manage", icon: "Building2" },
      { href: "/asset-applications", label: "Applications", perm: "assetAcquisition.view", icon: "Building2" },
      { href: "/asset-allocations", label: "Allocations", perm: "assetAcquisition.view", icon: "Building2" },
      { href: "/reports/asset-acquisitions", label: "Reports", perm: "reports.view", icon: "BarChart3" },
    ],
  },
  { href: "/complaints", label: "Complaints", perm: "complaint.view", icon: "MessageCircle" },
  { href: "/audit-log", label: "Audit Log", perm: "audit.view", icon: "ScrollText" },
  { href: "/notification-log", label: "Notification Delivery Log", perm: "audit.view", icon: "Mail" },
  { href: "/settings/users", label: "Staff Users", perm: "users.manage", icon: "UserCog" },
  { href: "/settings/organization", label: "Organization Settings", perm: "settings.manage", icon: "Settings" },
  { href: "/settings/api-keys", label: "API / ERP Integration", perm: "settings.manage", icon: "Plug" },
];

export const SELF_NAV: NavItem[] = [
  { href: "/me", label: "My Statement", perm: "self.view", icon: "FileText" },
  { href: "/me/asset-purchase", label: "Asset Purchase", perm: "self.request", icon: "Building2" },
  { href: "/me/complaints", label: "Complaints", perm: "self.request", icon: "MessageCircle" },
];
