"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadAssetDocumentAction, deleteAssetDocumentAction } from "@/app/actions/assetAcquisitions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";

const DOCUMENT_TYPES = [
  { value: "SURVEY_PLAN", label: "Survey Plan" },
  { value: "CERTIFICATE_OF_OCCUPANCY", label: "Certificate of Occupancy" },
  { value: "DEED_OF_ASSIGNMENT", label: "Deed of Assignment" },
  { value: "TITLE_REGISTRATION", label: "Title Registration" },
  { value: "ALLOCATION_LETTER", label: "Allocation Letter" },
  { value: "PURCHASE_AGREEMENT", label: "Purchase Agreement" },
  { value: "RECEIPT", label: "Receipt" },
  { value: "OWNERSHIP_TRANSFER", label: "Ownership Transfer" },
  { value: "IMAGE", label: "Image" },
  { value: "OTHER", label: "Other" },
];

export interface AssetDocumentRow {
  id: string;
  documentType: string;
  fileName: string;
  createdAt: string;
}

export function AssetDocumentList({ entityId, documents, canManage }: { entityId: string; documents: AssetDocumentRow[]; canManage: boolean }) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [documentType, setDocumentType] = useState("OTHER");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function upload() {
    const file = fileInputRef.current?.files?.[0];
    if (!file) return setError("Choose a file first.");
    setError(null);
    startTransition(async () => {
      const r = await uploadAssetDocumentAction({ entityType: "ASSET", entityId, documentType: documentType as never, file });
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      router.refresh();
    });
  }

  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      const r = await deleteAssetDocumentAction(id, entityId);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={documentType} onChange={(e) => setDocumentType(e.target.value)} className="w-56">
            {DOCUMENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
          <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="text-sm" />
          <Button type="button" size="sm" disabled={pending} onClick={upload}>
            Upload
          </Button>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <Table>
        <THead>
          <TR>
            <TH>Type</TH>
            <TH>File</TH>
            <TH>Uploaded</TH>
            {canManage && <TH>Actions</TH>}
          </TR>
        </THead>
        <TBody>
          {documents.map((d) => (
            <TR key={d.id}>
              <TD>{d.documentType.replace(/_/g, " ")}</TD>
              <TD>
                <a href={`/api/asset-documents/${d.id}`} target="_blank" rel="noreferrer" className="text-primary underline">
                  {d.fileName}
                </a>
              </TD>
              <TD>{new Date(d.createdAt).toLocaleDateString()}</TD>
              {canManage && (
                <TD>
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => remove(d.id)}>
                    Remove
                  </Button>
                </TD>
              )}
            </TR>
          ))}
          {documents.length === 0 && (
            <TR>
              <TD colSpan={canManage ? 4 : 3} className="py-6 text-center text-muted-foreground">
                No documents attached yet.
              </TD>
            </TR>
          )}
        </TBody>
      </Table>
    </div>
  );
}
