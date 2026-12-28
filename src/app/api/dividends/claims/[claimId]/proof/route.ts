import { NextResponse } from "next/server";
import { requireAction } from "@/lib/auth/session";
import { getPaymentProof } from "@/lib/services/dividendPayments";

export async function GET(_req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const ctx = await requireAction("dividend.view");
  const { claimId } = await params;
  const proof = await getPaymentProof(ctx, claimId);
  return new NextResponse(new Uint8Array(proof.proofOfPaymentData), {
    headers: {
      "Content-Type": proof.proofOfPaymentMimeType,
      "Content-Disposition": `inline; filename="${proof.proofOfPaymentFileName}"`,
    },
  });
}
