import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportAuditLogXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET() {
  const ctx = await requireAction("audit.view");
  const buffer = await exportAuditLogXlsx(ctx);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "audit-log" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="audit-log.xlsx"`,
    },
  });
}
