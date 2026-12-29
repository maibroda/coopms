export type Role = "ADMIN" | "TREASURER" | "MEMBER" | "SECRETARY" | "COMMITTEE" | "BRANCH_OFFICER" | "AUDITOR";

export const PERMISSIONS = [
  "dashboard.view",
  "member.view",
  "member.manage",
  "contribution.view",
  "contribution.manage",
  "loan.view",
  "loan.manage",
  "sale.view",
  "sale.manage",
  "schedule.view",
  "schedule.post",
  "reports.view",
  "settings.manage",
  "users.manage",
  "self.view",
  "self.request",
  "approvals.manage",
  "payments.manage",
  "audit.view",
  "dividend.view",
  "dividend.manage",
  "complaint.view",
  "complaint.manage",
  "ledger.view",
  "ledger.manage",
  "fixedAsset.manage",
  "assetAcquisition.view",
  "assetAcquisition.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  ADMIN: ALL,
  TREASURER: [
    "dashboard.view",
    "member.view",
    "member.manage",
    "contribution.view",
    "contribution.manage",
    "loan.view",
    "loan.manage",
    "sale.view",
    "sale.manage",
    "schedule.view",
    "schedule.post",
    "reports.view",
    "approvals.manage",
    "payments.manage",
    "audit.view",
    "dividend.view",
    "complaint.view",
    "complaint.manage",
    "ledger.view",
    "ledger.manage",
    "fixedAsset.manage",
    "assetAcquisition.view",
    "assetAcquisition.manage",
  ],
  MEMBER: ["self.view", "self.request"],
  // Records/minutes, member records, notifications — view-heavy, no money-moving authority.
  SECRETARY: [
    "dashboard.view",
    "member.view",
    "member.manage",
    "contribution.view",
    "loan.view",
    "sale.view",
    "schedule.view",
    "reports.view",
    "complaint.view",
    "assetAcquisition.view",
  ],
  // Oversight — broad view access, no approve/post/process authority.
  COMMITTEE: [
    "dashboard.view",
    "member.view",
    "contribution.view",
    "loan.view",
    "sale.view",
    "schedule.view",
    "reports.view",
    "dividend.view",
    "complaint.view",
    "ledger.view",
    "assetAcquisition.view",
  ],
  // A scoped-down Treasurer: manages members/loans/contributions end to end (including approving
  // member requests and posting the deduction schedule), but nothing cooperative-wide like
  // dividends, the ledger, or settings. Sees the whole cooperative — no branch/department data
  // scoping is enforced.
  BRANCH_OFFICER: [
    "dashboard.view",
    "member.view",
    "member.manage",
    "contribution.view",
    "contribution.manage",
    "loan.view",
    "loan.manage",
    "schedule.view",
    "schedule.post",
    "reports.view",
    "approvals.manage",
  ],
  // Read-only access to everything, including the audit log, for an external or internal auditor.
  AUDITOR: [
    "dashboard.view",
    "member.view",
    "contribution.view",
    "loan.view",
    "sale.view",
    "schedule.view",
    "reports.view",
    "dividend.view",
    "complaint.view",
    "ledger.view",
    "audit.view",
    "assetAcquisition.view",
  ],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Where to send a signed-in user by default — members land on their own statement. */
export function landingPath(role: Role): string {
  return role === "MEMBER" ? "/me" : "/dashboard";
}

export class ForbiddenError extends Error {
  constructor(permission: string) {
    super(`You do not have permission to perform this action (${permission}).`);
    this.name = "ForbiddenError";
  }
}
