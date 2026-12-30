import { beforeEach } from "vitest";
import { config } from "dotenv";

// Point every test at the dedicated coopms_test database instead of the real dev/demo one —
// this file must run (via vitest's setupFiles) before any test imports src/lib/db, since that
// module reads process.env.DATABASE_URL once, at first import, to build its Prisma client.
config({ path: ".env.test" });

// A real provider key sitting in the developer's own root .env (needed for local dev) must never
// leak into a test run and make real calls to a live, paid, external API. Deleting these once
// here isn't enough: the first Prisma query of a test file lazily triggers prisma.config.ts,
// which does its own unconditional `import "dotenv/config"` and reloads the real root .env —
// re-populating these after this module has already run. Re-deleting before every test closes
// that gap regardless of when in the run that reload happens.
function clearProviderEnv() {
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  delete process.env.TERMII_API_KEY;
  delete process.env.TERMII_SENDER_ID;
  delete process.env.CRON_SECRET;
}
clearProviderEnv();
beforeEach(clearProviderEnv);

// Several test files look up a seeded account (e.g. code "1010") directly in their own
// `beforeAll`, assuming some other test file's setup already created it — true only by luck of
// vitest's worker scheduling. Seeding it here, once per worker before that worker's own test file
// runs, removes the dependency on run order. Imported dynamically (not statically) so this
// module's own `config()` call above sets DATABASE_URL before `@/lib/db` reads it at import time.
const { ensureFixedAssetAccounts, ensureAssetAcquisitionAccounts } = await import("@/lib/services/ledger");
await ensureFixedAssetAccounts();
await ensureAssetAcquisitionAccounts();
