import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportProfitAndLossXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET(req: NextRequest) {
  const ctx = await requireAction("reports.view");
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const buffer = await exportProfitAndLossXlsx(ctx, year);
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "profit-and-loss" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="profit-and-loss-${year}.xlsx"`,
    },
  });
}
