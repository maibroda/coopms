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
