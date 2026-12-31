import { requirePage } from "@/lib/auth/session";
import { listNotificationDeliveries } from "@/lib/services/notifications";
import { getCachedSettings } from "@/lib/services/settings";
import { can } from "@/lib/auth/permissions";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";
import { RetryDeliveryButton } from "@/components/forms/retry-delivery-button";

export default async function NotificationLogPage() {
  const ctx = await requirePage("audit.view");
  const [deliveries, settings] = await Promise.all([listNotificationDeliveries(ctx, { take: 200 }), getCachedSettings(ctx)]);
  const canRetry = can(ctx.role, "settings.manage");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Notification Delivery Log</h1>
          <p className="text-sm text-muted-foreground">
            Every outbound email/SMS attempt — sent, skipped, or failed with the provider&apos;s own error. A notification failing to
            send never blocks the action that triggered it, so this is the only record of it happening. Most recent 200 shown.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/api/exports/notification-log">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Notification Delivery Log"
          periodLabel="Most recent 200 entries"
          generatedBy={ctx.name}
        />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Channel</TH>
                <TH>Target</TH>
                <TH>Recipient</TH>
                <TH>Category</TH>
                <TH>Status</TH>
                <TH>Error</TH>
                {canRetry && <TH className="no-print">Actions</TH>}
              </TR>
            </THead>
            <TBody>
              {deliveries.map((d) => (
                <TR key={d.id}>
                  <TD>{d.createdAt.toLocaleString("en-NG")}</TD>
                  <TD>{d.channel}</TD>
                  <TD>{d.target}</TD>
                  <TD>{d.recipientName ?? "—"}</TD>
                  <TD>{d.category.replace(/_/g, " ")}</TD>
                  <TD>
                    <StatusBadge status={d.status} />
                  </TD>
                  <TD className="text-xs text-muted-foreground">{d.error ?? ""}</TD>
                  {canRetry && (
                    <TD className="no-print">
                      {d.status === "FAILED" && d.title && d.body ? <RetryDeliveryButton id={d.id} /> : null}
                    </TD>
                  )}
                </TR>
              ))}
              {deliveries.length === 0 && (
                <TR>
                  <TD colSpan={canRetry ? 8 : 7} className="py-8 text-center text-muted-foreground">
                    No delivery attempts recorded yet.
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
