import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { listMembersPaginated } from "@/lib/services/members";
import { getCachedSettings } from "@/lib/services/settings";
import { naira } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { parsePage, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { PaginationControls } from "@/components/pagination-controls";
import { PrintButton } from "@/components/print-button";
import { ReportPrintHeader } from "@/components/report-print-header";

const REGION_LABELS: Record<string, string> = {
  SOUTH_WEST: "South West",
  LAGOS: "Lagos",
  NORTH_CENTRAL: "North Central",
  NORTH_EAST: "North East",
  SOUTH_SOUTH: "South South",
  SOUTH_EAST: "South East",
};

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const ctx = await requirePage("member.view");
  const { q, page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const [result, settings] = await Promise.all([
    listMembersPaginated(ctx, { q, page, pageSize: DEFAULT_PAGE_SIZE }),
    getCachedSettings(ctx),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-xl font-semibold">Members</h1>
          <p className="text-sm text-muted-foreground">{result.total} member(s)</p>
        </div>
        <div className="flex gap-2">
          <form className="flex gap-2">
            <input
              name="q"
              defaultValue={q}
              placeholder="Search name, number, department…"
              className="h-9 w-64 rounded-md border border-input bg-card px-3 text-sm"
            />
            <Button variant="outline" type="submit">
              Search
            </Button>
          </form>
          <Link href="/members/import">
            <Button variant="outline">Bulk import</Button>
          </Link>
          <a href="/api/exports/members">
            <Button variant="outline">Export XLSX</Button>
          </a>
          <PrintButton label="Print / Save as PDF" />
          <Link href="/members/new">
            <Button>Add member</Button>
          </Link>
        </div>
      </div>

      <div className="print-area space-y-4">
        <ReportPrintHeader
          orgName={settings.orgName}
          logoUrl={settings.logoUrl}
          title="Members"
          periodLabel={`Page ${result.page} of ${result.totalPages}${q ? ` · search: "${q}"` : ""} — full list via Export XLSX`}
          generatedBy={ctx.name}
        />
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Membership #</TH>
                <TH>Full name</TH>
                <TH>Type</TH>
                <TH>Department</TH>
                <TH>Region</TH>
                <TH>Date joined</TH>
                <TH>Monthly contribution</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {result.items.map((m) => (
                <TR key={m.id}>
                  <TD>
                    <Link href={`/members/${m.id}`} className="font-medium text-primary underline">
                      {m.membershipNumber}
                    </Link>
                  </TD>
                  <TD>{m.fullName}</TD>
                  <TD>{m.memberType === "EXTERNAL" ? "External" : "Employee"}</TD>
                  <TD>{m.department ?? "—"}</TD>
                  <TD>{REGION_LABELS[m.region] ?? m.region}</TD>
                  <TD>{fmtDate(m.dateJoined)}</TD>
                  <TD>{naira(m.monthlyContribution)}</TD>
                  <TD>
                    <StatusBadge status={m.status} />
                  </TD>
                </TR>
              ))}
              {result.items.length === 0 && (
                <TR>
                  <TD colSpan={8} className="py-8 text-center text-muted-foreground">
                    No members found.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
          <div className="no-print">
            <PaginationControls
              page={result.page}
              totalPages={result.totalPages}
              total={result.total}
              searchParams={{ q }}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
