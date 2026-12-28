import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { generateFixedAssetImportTemplate } from "@/lib/services/fixedAssetImport";

export async function GET() {
  await requireAction("fixedAsset.manage");
  const buffer = await generateFixedAssetImportTemplate();
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="fixed-assets-template.xlsx"`,
    },
  });
}
