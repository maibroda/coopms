"use client";
import { useActionState } from "react";
import { importFixedAssetsAction } from "@/app/actions/fixedAssetImport";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";

export function FixedAssetImportForm() {
  const [state, action, pending] = useActionState(importFixedAssetsAction, undefined);

  return (
    <div className="space-y-4">
      <a href="/api/fixed-assets/import-template">
        <Button variant="outline" type="button">
          Download template
        </Button>
      </a>

      <form action={action} className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-foreground/80">Excel file (.xlsx)</label>
          <input
            name="file"
            type="file"
            accept=".xlsx"
            required
            className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm"
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Uploading…" : "Upload"}
        </Button>
      </form>

      {state?.error && <p className="text-sm text-destructive">{state.error}</p>}

      {state?.result?.ok && (
        <p className="text-sm text-emerald-700">Imported {state.result.imported} asset(s).</p>
      )}

      {state?.result && !state.result.ok && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-sm text-destructive">
              Import rejected — nothing was added. Fix the row(s) below and re-upload the whole file.
            </p>
            <Table>
              <THead>
                <TR>
                  <TH>Row</TH>
                  <TH>Problem</TH>
                </TR>
              </THead>
              <TBody>
                {state.result.errors.map((e) => (
                  <TR key={e.row}>
                    <TD>{e.row}</TD>
                    <TD className="text-destructive">{e.message}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
