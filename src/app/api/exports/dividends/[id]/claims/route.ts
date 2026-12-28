import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportDividendClaimsXlsx } from "@/lib/services/exports";
import { getDeclaration } from "@/lib/services/dividends";
import type { DividendClaimStatus } from "@prisma/client";

const VALID_STATUSES = new Set<DividendClaimStatus>([
  "AWAITING_CLAIM",
  "CLAIMED",
  "PENDING_VERIFICATION",
  "APPROVED_FOR_PAYMENT",
  "PAYMENT_PROCESSING",
  "PAID",
  "REINVESTED",
  "EXPIRED_REINVESTED",
  "CANCELLED",
  "DISPUTED",
  "EXPIRED_UNCLAIMED",
  "MISSING_BANK_DETAILS",
]);

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAction("dividend.view");
  const { id } = await params;
  // Optional ?status=PENDING_VERIFICATION,APPROVED_FOR_PAYMENT — the "payment batch" export for
  // staff to take to the bank, filtered to just the payable statuses rather than every claim.
  const statusParam = new URL(req.url).searchParams.get("status");
  const statuses = statusParam
    ?.split(",")
    .map((s) => s.trim())
    .filter((s): s is DividendClaimStatus => VALID_STATUSES.has(s as DividendClaimStatus));
  const [declaration, buffer] = await Promise.all([getDeclaration(ctx, id), exportDividendClaimsXlsx(ctx, id, { statuses })]);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="dividend-${declaration.year}-claims.xlsx"`,
    },
  });
}
