import { requirePage } from "@/lib/auth/session";
import { listAuditLog } from "@/lib/services/auditLog";
import { getCachedSettings } from "@/lib/services/settings";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function AuditLogPage() {
  const ctx = await requirePage("audit.view");
  const [entries, settings] = await Promise.all([listAuditLog(ctx, { take: 200 }), getCachedSettings(ctx)]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Audit Log</h1>
          <p className="text-sm text-muted-foreground">
            Append-only record of every balance-changing and approval action. Most recent 200 entries shown; the export covers up to
            10,000.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/api/exports/audit-log">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Audit Log"
          periodLabel="Most recent 200 entries"
          generatedBy={ctx.name}
        />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Actor</TH>
                <TH>Action</TH>
                <TH>Entity</TH>
              </TR>
            </THead>
            <TBody>
              {entries.map((e) => (
                <TR key={e.id}>
                  <TD>{e.createdAt.toLocaleString("en-NG")}</TD>
                  <TD>{e.actorName}</TD>
                  <TD>{e.action.replace(/_/g, " ")}</TD>
                  <TD>
                    {e.entityType} · {e.entityId.slice(0, 10)}…
                  </TD>
                </TR>
              ))}
              {entries.length === 0 && (
                <TR>
                  <TD colSpan={4} className="py-8 text-center text-muted-foreground">
                    No activity recorded yet.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </Card>
      </div>
    </div>
  );
}
