import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportMemberAssetPurchaseReportXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET(req: NextRequest) {
  const ctx = await requireAction("reports.view");
  const sp = req.nextUrl.searchParams;
  const buffer = await exportMemberAssetPurchaseReportXlsx(ctx, {
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    memberId: sp.get("memberId") ?? undefined,
  });
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "asset-member-purchases" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="member-asset-purchase-report.xlsx"`,
    },
  });
}
