import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Request-scoped "current organization" — set once per request (requirePage/requireAction,
 * requireApiKey) via enterOrganizationContext(), then read by the Prisma Client Extension in
 * lib/db.ts to auto-scope queries without threading organizationId through every call site.
 * Deliberately a no-op (never throws) when nothing has set it — pre-auth flows (login, member
 * self-signup) and any code that runs outside a request both fall through to running unscoped,
 * exactly as they did before Phase 0. Tightening that is explicitly later hardening work, not
 * this phase's.
 */
const storage = new AsyncLocalStorage<{ organizationId: string }>();

/** Enters the context for the rest of the current async call chain. No-ops on a falsy id. */
export function enterOrganizationContext(organizationId: string | null | undefined): void {
  if (!organizationId) return;
  storage.enterWith({ organizationId });
}

export function getOrganizationId(): string | undefined {
  return storage.getStore()?.organizationId;
}
