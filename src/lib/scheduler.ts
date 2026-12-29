import { runAllDueRemindersAndExpiry } from "./services/dividendReminders";
import { runAssetArrearsReminderSweep } from "./services/assetPayments";

const INTERVAL_MS = 24 * 60 * 60 * 1000;

declare global {
  // eslint-disable-next-line no-var
  var __coopmsSchedulerStarted: boolean | undefined;
}

/** coopms has no cloud deployment yet (no Render/Vercel config) — HALOGEN runs as a long-lived
 * `next dev`/`next start` process on this machine, so an in-process timer is what keeps the
 * dividend reminder/expiry sweep running unattended, as long as that process stays up. If coopms
 * later moves to a host with real cron, that host's scheduler can hit POST /api/cron/dividend-sweep
 * instead — both call the same runAllDueRemindersAndExpiry(), so nothing else has to change.
 *
 * Guarded by a global flag rather than module-local state: Next.js dev can re-run this module on
 * hot reload, which would otherwise stack up duplicate intervals on every edit. */
export function startScheduler() {
  if (globalThis.__coopmsSchedulerStarted) return;
  globalThis.__coopmsSchedulerStarted = true;

  const run = () => {
    runAllDueRemindersAndExpiry().catch((err) => {
      console.error("[scheduler] dividend reminder/expiry sweep failed:", err);
    });
    runAssetArrearsReminderSweep().catch((err) => {
      console.error("[scheduler] asset arrears reminder sweep failed:", err);
    });
  };

  // Once on startup too, not just after the first full interval — otherwise a declaration whose
  // deadline passed while the server was down would wait up to 24h after a restart to be caught.
  // Safe either way: sweepDeclaration() is idempotent.
  run();
  setInterval(run, INTERVAL_MS);
}
