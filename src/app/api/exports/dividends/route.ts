import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportDividendDeclarationsXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET() {
  const ctx = await requireAction("dividend.view");
  const buffer = await exportDividendDeclarationsXlsx(ctx);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "dividend-declarations" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="dividend-declarations.xlsx"`,
    },
  });
}
