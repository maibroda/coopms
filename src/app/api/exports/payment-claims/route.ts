import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportPaymentClaimsXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET() {
  const ctx = await requireAction("payments.manage");
  const buffer = await exportPaymentClaimsXlsx(ctx);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "payment-claims" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="payment-claims.xlsx"`,
    },
  });
}
