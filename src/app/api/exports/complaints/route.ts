import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportComplaintsXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET() {
  const ctx = await requireAction("complaint.view");
  const buffer = await exportComplaintsXlsx(ctx);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "complaints" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="complaints.xlsx"`,
    },
  });
}
