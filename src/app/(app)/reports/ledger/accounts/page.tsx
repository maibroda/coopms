import { requirePage } from "@/lib/auth/session";
import { listAccounts } from "@/lib/services/ledger";
import { AccountManager } from "@/components/forms/ledger-form";

export default async function LedgerAccountsPage() {
  const ctx = await requirePage("ledger.view");
  const accounts = await listAccounts(ctx);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Chart of accounts</h1>
        <p className="text-sm text-muted-foreground">Only an Admin can add or deactivate accounts.</p>
      </div>
      <AccountManager
        canManage={ctx.role === "ADMIN"}
        accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, isActive: a.isActive }))}
      />
    </div>
  );
}
