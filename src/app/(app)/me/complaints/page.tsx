import { redirect } from "next/navigation";
import { requirePage } from "@/lib/auth/session";
import { listMyComplaints } from "@/lib/services/complaints";
import { FileComplaintForm, ComplaintList } from "@/components/forms/complaint-form";

export default async function MyComplaintsPage() {
  const ctx = await requirePage("self.request");
  if (!ctx.memberId) redirect("/me");
  const complaints = await listMyComplaints(ctx);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Complaints</h1>
        <p className="text-sm text-muted-foreground">
          Only you, the Treasurer, and an Admin can see what you file here.
        </p>
      </div>
      <FileComplaintForm />
      <ComplaintList
        role="MEMBER"
        complaints={complaints.map((c) => ({
          id: c.id,
          subject: c.subject,
          description: c.description,
          status: c.status,
          createdAt: c.createdAt,
          notes: c.notes.map((n) => ({ id: n.id, authorName: n.authorName, body: n.body, createdAt: n.createdAt })),
        }))}
      />
    </div>
  );
}
