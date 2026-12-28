/**
 * Thin wrapper over the Resend HTTP API — no SDK dependency, just `fetch`, so it's easy to mock
 * in tests. Returns a result instead of throwing: the caller (notifications.ts) is fire-and-
 * forget by design, and a failed send must never bubble up to whatever triggered it.
 */
export interface SendResult {
  status: "sent" | "failed" | "skipped";
  providerId?: string;
  error?: string;
}

export async function sendEmail(input: { to: string; subject: string; text: string }): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) {
    return { status: "skipped", error: "RESEND_API_KEY/RESEND_FROM not configured" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: input.to, subject: input.subject, text: input.text }),
    });
    const data = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
    if (!res.ok) {
      return { status: "failed", error: data?.message ?? `Resend responded ${res.status}` };
    }
    return { status: "sent", providerId: data?.id };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : "Unknown email send error" };
  }
}
