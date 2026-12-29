import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { exportAssetAcquisitionsXlsx } from "@/lib/services/exports";

export async function GET() {
  const ctx = await requireAction("assetAcquisition.view");
  const buffer = await exportAssetAcquisitionsXlsx(ctx);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="asset-acquisitions.xlsx"`,
    },
  });
}
