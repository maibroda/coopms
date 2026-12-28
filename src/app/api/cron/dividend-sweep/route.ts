import { NextResponse } from "next/server";
import { runAllDueRemindersAndExpiry } from "@/lib/services/dividendReminders";

/** Lets an external scheduler (a hosting provider's cron, Windows Task Scheduler, etc.) trigger
 * the same automatic dividend reminder/expiry sweep as the in-process one in src/lib/scheduler.ts
 * — no staff login involved, authenticated by a shared secret instead. Fails closed: with no
 * CRON_SECRET configured, every request is refused rather than left open. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });

  const provided = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (provided !== secret) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const result = await runAllDueRemindersAndExpiry();
  return NextResponse.json(result);
}
