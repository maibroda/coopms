import { requirePage } from "@/lib/auth/session";
import { getLedgerTrialBalance } from "@/lib/services/ledger";
import { naira } from "@/lib/money";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";

export default async function LedgerTrialBalancePage() {
  const ctx = await requirePage("ledger.view");
  const tb = await getLedgerTrialBalance(ctx);

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">General Ledger Trial Balance</h1>
        <p className="text-sm text-muted-foreground">
          The real double-entry trial balance of the General Ledger above — distinct from the existing{" "}
          <a href="/reports/trial-balance" className="underline">
            Trial Balance
          </a>{" "}
          report, which mirrors HALOGEN&apos;s own template and isn&apos;t expected to balance. This one always does,
          by construction.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>As of {tb.asOf.toLocaleDateString()}</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Code</TH>
              <TH>Account</TH>
              <TH>Type</TH>
              <TH>Debit</TH>
              <TH>Credit</TH>
            </TR>
          </THead>
          <TBody>
            {tb.lines.map((l) => (
              <TR key={l.accountId}>
                <TD>{l.code}</TD>
                <TD>{l.name}</TD>
                <TD>{l.type}</TD>
                <TD>{l.debit > 0 ? naira(l.debit) : ""}</TD>
                <TD>{l.credit > 0 ? naira(l.credit) : ""}</TD>
              </TR>
            ))}
            {tb.lines.length === 0 && (
              <TR>
                <TD colSpan={5} className="py-6 text-center text-muted-foreground">
                  No entries posted yet.
                </TD>
              </TR>
            )}
            <TR>
              <TD colSpan={3} className="font-medium">
                Total
              </TD>
              <TD className="font-medium">{naira(tb.totalDebit)}</TD>
              <TD className="font-medium">{naira(tb.totalCredit)}</TD>
            </TR>
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
