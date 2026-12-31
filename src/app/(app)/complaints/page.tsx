import { requirePage } from "@/lib/auth/session";
import { listComplaints } from "@/lib/services/complaints";
import { getCachedSettings } from "@/lib/services/settings";
import { ComplaintList } from "@/components/forms/complaint-form";
import { can } from "@/lib/auth/permissions";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

export default async function ComplaintsPage() {
  const ctx = await requirePage("complaint.view");
  const [complaints, settings] = await Promise.all([listComplaints(ctx), getCachedSettings(ctx)]);

  const open = complaints.filter((c) => c.status === "OPEN");
  const escalated = complaints.filter((c) => c.status === "ESCALATED");
  const resolved = complaints.filter((c) => c.status === "RESOLVED");
  const role = ctx.role === "ADMIN" ? "STAFF_ADMIN" : can(ctx.role, "complaint.manage") ? "STAFF_TREASURER" : "STAFF_VIEW_ONLY";

  const toView = (list: typeof complaints) =>
    list.map((c) => ({
      id: c.id,
      subject: c.subject,
      description: c.description,
      status: c.status,
      createdAt: c.createdAt,
      memberName: c.member.fullName,
      notes: c.notes.map((n) => ({ id: n.id, authorName: n.authorName, body: n.body, createdAt: n.createdAt })),
    }));

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Complaints</h1>
          <p className="text-sm text-muted-foreground">
            Treasurer handles a complaint first; once escalated, only an Admin can act on it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/api/exports/complaints">
            <Button variant="outline" size="sm">
              Export XLSX
            </Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
        </div>
      </div>

      <div className="print-area space-y-6">
        <ReportPrintHeader orgName={settings.orgName} logoUrl={settings.logoUrl} title="Complaints" periodLabel="All complaints" generatedBy={ctx.name} />

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">Open ({open.length})</h2>
          <ComplaintList role={role} complaints={toView(open)} />
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">Escalated ({escalated.length})</h2>
          <ComplaintList role={role} complaints={toView(escalated)} />
        </section>

        {resolved.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">Resolved ({resolved.length})</h2>
            <ComplaintList role={role} complaints={toView(resolved)} />
          </section>
        )}
      </div>
    </div>
  );
}
