import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { getOrganizationId } from "@/lib/auth/orgContext";

// Prisma with the node-postgres driver adapter (query compiler — no native engine binary required).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Models that carry a plain (non-FK) organizationId column as of the multi-org Phase 0 schema —
 * see prisma/schema.prisma's Organization model comment. Deliberately excludes:
 *  - User: email must stay checkable for global uniqueness (login, duplicate-account checks)
 *    across the whole deployment, not just the caller's own org — auto-scoping these queries
 *    would silently break that.
 *  - CooperativeSettings, AssetPurchaseSettings: both still fetched as a single untagged
 *    singleton via `findFirst()` with no where at all — rescoped explicitly in settings.ts
 *    instead (getSettings/getCachedSettings, getAssetPurchaseSettings/getCachedAssetPurchaseSettings),
 *    not auto-scoped here.
 *  - Organization itself has no organizationId column to inject.
 */
const TENANT_MODELS = new Set([
  "Account",
  "ApiKey",
  "AssetAcquisition",
  "AssetAllocation",
  "AssetAllocationOwner",
  "AssetApplication",
  "AssetCancellation",
  "AssetDocument",
  "AssetInstalment",
  "AssetOwnershipRecord",
  "AssetPayment",
  "AssetUnit",
  "AuditLog",
  "BalanceImport",
  "BalanceImportRow",
  "BankAccount",
  "BankAccountBalance",
  "Complaint",
  "ComplaintNote",
  "Contribution",
  "DeductionScheduleRun",
  "DividendAllocation",
  "DividendAllocationScenario",
  "DividendClaim",
  "DividendScenarioAllocation",
  "DividendScenarioSnapshot",
  "Expense",
  "FinancialYearClose",
  "FixedAsset",
  "JournalEntry",
  "JournalEntryLine",
  "Loan",
  "LoanProduct",
  "LoanRepayment",
  "Member",
  "NotificationDelivery",
  "NotificationEvent",
  "PasswordResetToken",
  "PaymentClaim",
  "ProductRepayment",
  "ProductSale",
  "ShareCapitalContribution",
  "SurplusDeclaration",
]);

const WHERE_OPERATIONS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "update",
  "delete",
  "updateMany",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
]);

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const base = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  /**
   * Defense-in-depth tenant scoping (multi-org Phase 0 — see prisma/schema.prisma). When a
   * request has entered an organization context (requirePage/requireAction/requireApiKey, via
   * lib/auth/orgContext.ts), every query against a tenant model gets organizationId merged into
   * its `where` (or `data`, for creates) whenever the caller didn't already specify one —
   * explicit scoping in service code always wins, this only fills gaps. With no context active
   * (pre-auth flows, scripts, tests that call a service directly) this is a deliberate no-op,
   * not a throw: tightening that into a hard requirement is later isolation-hardening work, not
   * Phase 0's.
   */
  return base.$extends({
    name: "organizationScoping",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_MODELS.has(model)) return query(args);
          const organizationId = getOrganizationId();
          if (!organizationId) return query(args);

          const a = (args ?? {}) as Record<string, unknown>;

          if (WHERE_OPERATIONS.has(operation)) {
            const where = (a.where ?? {}) as Record<string, unknown>;
            if (where.organizationId === undefined) where.organizationId = organizationId;
            a.where = where;
          } else if (operation === "create") {
            const data = (a.data ?? {}) as Record<string, unknown>;
            if (data.organizationId === undefined) data.organizationId = organizationId;
            a.data = data;
          } else if (operation === "createMany") {
            const data = a.data;
            if (Array.isArray(data)) {
              a.data = data.map((row) => {
                const r = row as Record<string, unknown>;
                return r.organizationId === undefined ? { ...r, organizationId } : r;
              });
            }
          } else if (operation === "upsert") {
            const where = (a.where ?? {}) as Record<string, unknown>;
            if (where.organizationId === undefined) where.organizationId = organizationId;
            a.where = where;
            const create = (a.create ?? {}) as Record<string, unknown>;
            if (create.organizationId === undefined) create.organizationId = organizationId;
            a.create = create;
          }

          return query(a as typeof args);
        },
      },
    },
  });
}

// createClient()'s $extends() return type is structurally incompatible with Prisma.TransactionClient
// (used throughout the service layer for $transaction callbacks) — widen back to the plain
// PrismaClient interface. This only affects what TypeScript checks against; the extension still
// runs on every query at runtime regardless of how the binding is typed.
export const db: PrismaClient = (globalForPrisma.prisma ?? createClient()) as PrismaClient;
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export type Db = PrismaClient;
