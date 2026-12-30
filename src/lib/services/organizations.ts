import { db } from "@/lib/db";

let cached: { id: string; expiresAt: number } | null = null;
const CACHE_TTL_MS = 30_000;

/**
 * Phase 0 only: exactly one Organization exists. This resolves it so login, signup and
 * user-creation always have a concrete organizationId to stamp on the User row, even before a
 * real org-selection flow exists (Phase 2+). Short-TTL cached, same pattern as
 * getCachedSettings() — read on every login/signup, so worth not hitting the DB every time.
 */
export async function getDefaultOrganizationId(): Promise<string | null> {
  if (cached && cached.expiresAt > Date.now()) return cached.id;
  const org = await db.organization.findFirst({ orderBy: { createdAt: "asc" } });
  if (!org) return null;
  cached = { id: org.id, expiresAt: Date.now() + CACHE_TTL_MS };
  return org.id;
}
