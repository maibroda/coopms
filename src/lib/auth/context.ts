import type { Role } from "./permissions";

/** Request context passed to every service. */
export interface Ctx {
  userId: string;
  role: Role;
  name: string;
  email: string;
  memberId?: string | null;
  /** Phase 0 of the multi-organization rearchitecture. Optional (not just nullable) so every
   * Ctx literal built before this field existed — test fixtures especially — still typechecks;
   * treat a missing value the same as null (no org to scope by) rather than assuming it's set.
   * The synthetic API_CTX (apiContext.ts) also leaves this null, relying on the
   * AsyncLocalStorage-backed Prisma extension in lib/db.ts for scoping instead. */
  organizationId?: string | null;
  isSuperuser?: boolean;
}
