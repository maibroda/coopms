import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { getAssetDocument } from "@/lib/services/assetAcquisitions";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAction("assetAcquisition.view");
  const { id } = await params;
  const doc = await getAssetDocument(ctx, id);
  return new NextResponse(new Uint8Array(doc.data), {
    headers: {
      "Content-Type": doc.mimeType,
      "Content-Disposition": `inline; filename="${doc.fileName}"`,
    },
  });
}
