import { NextRequest, NextResponse } from "next/server";
import { verifyApiKey } from "@/lib/services/apiKeys";
import { getDefaultOrganizationId } from "@/lib/services/organizations";
import { enterOrganizationContext } from "./orgContext";
import type { Ctx } from "./context";

/**
 * Synthetic read-only context for requests authenticated by API key rather than a user session.
 * organizationId stays null here (there's no per-request value to put on this shared constant) —
 * requireApiKey enters the AsyncLocalStorage org context separately, which is what the Prisma
 * extension in lib/db.ts actually relies on for scoping these requests.
 */
export const API_CTX: Ctx = {
  userId: "api",
  role: "ADMIN",
  name: "API integration",
  email: "api@system.local",
  organizationId: null,
  isSuperuser: false,
};

export async function requireApiKey(req: NextRequest): Promise<NextResponse | null> {
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  const ok = await verifyApiKey(bearer);
  if (!ok) return NextResponse.json({ error: "Missing or invalid API key." }, { status: 401 });
  enterOrganizationContext(await getDefaultOrganizationId());
  return null;
}
