import { NextRequest, NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportSavingsContributionsXlsx } from "@/lib/services/exports";
import { logAudit } from "@/lib/services/auditLog";

export async function GET(req: NextRequest) {
  const ctx = await requireAction("reports.view");
  const sp = req.nextUrl.searchParams;
  const mode = sp.get("mode") === "range" ? "range" : "asOf";
  const buffer = await exportSavingsContributionsXlsx(ctx, {
    mode,
    asOf: sp.get("asOf") ?? undefined,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
  });
  await logAudit(ctx, { action: "REPORT_EXPORTED", entityType: "Report", entityId: "savings-contributions" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="savings-contributions-report.xlsx"`,
    },
  });
}
