import type { SendResult } from "./email";

/** Accepts common Nigerian formats (0803..., +234803..., 234803...) and normalizes to the
 * 234-prefixed, no-plus form Termii expects. Returns null if it doesn't look like a Nigerian
 * mobile number at all, so a bad value is skipped with a clear reason rather than sent blind. */
export function normalizeNigerianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) return `234${digits.slice(1)}`;
  if (digits.length === 13 && digits.startsWith("234")) return digits;
  if (digits.length === 10 && !digits.startsWith("0")) return `234${digits}`;
  return null;
}

export async function sendSms(input: { to: string; message: string }): Promise<SendResult> {
  const apiKey = process.env.TERMII_API_KEY;
  const senderId = process.env.TERMII_SENDER_ID;
  if (!apiKey || !senderId) {
    return { status: "skipped", error: "TERMII_API_KEY/TERMII_SENDER_ID not configured" };
  }

  const to = normalizeNigerianPhone(input.to);
  if (!to) {
    return { status: "failed", error: `"${input.to}" doesn't look like a Nigerian mobile number` };
  }

  try {
    const res = await fetch("https://api.ng.termii.com/api/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to, from: senderId, sms: input.message, type: "plain", channel: "generic", api_key: apiKey }),
    });
    const data = (await res.json().catch(() => null)) as { message_id?: string; message?: string } | null;
    if (!res.ok) {
      return { status: "failed", error: data?.message ?? `Termii responded ${res.status}` };
    }
    return { status: "sent", providerId: data?.message_id };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : "Unknown SMS send error" };
  }
}
