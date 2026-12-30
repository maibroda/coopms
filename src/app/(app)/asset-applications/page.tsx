import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { listApplications } from "@/lib/services/assetApplications";
import { fmtDate } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";

export default async function AssetApplicationsPage() {
  const ctx = await requirePage("assetAcquisition.view");
  const applications = await listApplications(ctx);
  const canManage = can(ctx.role, "assetAcquisition.manage");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Asset Applications</h1>
          <p className="text-sm text-muted-foreground">{applications.length} application(s) on record.</p>
        </div>
        {canManage && (
          <Link href="/asset-applications/new">
            <Button>New application</Button>
          </Link>
        )}
      </div>

      <Card>
        <Table>
          <THead>
            <TR>
              <TH>Member</TH>
              <TH>Asset</TH>
              <TH>Units</TH>
              <TH>Submitted</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {applications.map((a) => (
              <TR key={a.id}>
                <TD>{a.member.fullName}</TD>
                <TD>
                  <Link href={`/asset-applications/${a.id}`} className="text-primary underline">
                    {a.asset.title}
                  </Link>
                </TD>
                <TD>{a.unitsRequested}</TD>
                <TD>{fmtDate(a.createdAt)}</TD>
                <TD>
                  <StatusBadge status={a.status} />
                </TD>
              </TR>
            ))}
            {applications.length === 0 && (
              <TR>
                <TD colSpan={5} className="py-8 text-center text-muted-foreground">
                  No asset applications on record.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
