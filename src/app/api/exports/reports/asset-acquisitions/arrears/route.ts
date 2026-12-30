import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportAssetArrearsReportXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET() {
  const ctx = await requireAction("reports.view");
  const buffer = await exportAssetArrearsReportXlsx(ctx);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "asset-arrears" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="asset-default-arrears-report.xlsx"`,
    },
  });
}
