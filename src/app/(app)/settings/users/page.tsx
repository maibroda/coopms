import { requirePage } from "@/lib/auth/session";
import { listStaffUsers } from "@/lib/services/users";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { CreateStaffUserForm, StaffUserStatusButton } from "@/components/forms/staff-user-form";

export default async function StaffUsersPage() {
  const ctx = await requirePage("users.manage");
  const users = await listStaffUsers(ctx);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Staff Users</h1>
        <p className="text-sm text-muted-foreground">
          Logins for Admin, Treasurer, Secretary, Committee, Branch Officer and Auditor accounts. A member&apos;s own login is
          created through their self-activation page instead, not here.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Create a staff account</CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          <CreateStaffUserForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Staff accounts ({users.length})</CardTitle>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Name</TH>
              <TH>Email</TH>
              <TH>Role</TH>
              <TH>Status</TH>
              <TH>Created</TH>
              <TH>Actions</TH>
            </TR>
          </THead>
          <TBody>
            {users.map((u) => (
              <TR key={u.id}>
                <TD>{u.name}</TD>
                <TD>{u.email}</TD>
                <TD>{u.role.replace(/_/g, " ")}</TD>
                <TD>{u.status === "ACTIVE" ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Inactive</Badge>}</TD>
                <TD>{u.createdAt.toLocaleDateString("en-NG")}</TD>
                <TD>
                  {u.id === ctx.userId ? (
                    <span className="text-xs text-muted-foreground">This is you</span>
                  ) : (
                    <StaffUserStatusButton id={u.id} status={u.status} />
                  )}
                </TD>
              </TR>
            ))}
            {users.length === 0 && (
              <TR>
                <TD colSpan={6} className="py-6 text-center text-muted-foreground">
                  No staff accounts yet.
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
