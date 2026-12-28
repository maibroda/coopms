"use server";
import { revalidatePath } from "next/cache";
import { requireAction } from "@/lib/auth/session";
import { importFixedAssets, type FixedAssetImportResult } from "@/lib/services/fixedAssetImport";

export async function importFixedAssetsAction(
  _prev: { error?: string; result?: FixedAssetImportResult } | undefined,
  form: FormData,
): Promise<{ error?: string; result?: FixedAssetImportResult }> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an .xlsx file to upload." };

  try {
    const ctx = await requireAction("fixedAsset.manage");
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await importFixedAssets(ctx, file.name, buffer);
    revalidatePath("/reports/fixed-assets", "layout");
    revalidatePath("/reports/ledger", "layout");
    return { result };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
