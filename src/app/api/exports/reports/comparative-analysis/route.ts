import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportComparativeAnalysisXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET(req: NextRequest) {
  const ctx = await requireAction("reports.view");
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const buffer = await exportComparativeAnalysisXlsx(ctx, year);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "comparative-analysis" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="comparative-analysis-${year}.xlsx"`,
    },
  });
}
