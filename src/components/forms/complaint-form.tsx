"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { fileComplaintAction, addNoteAction, escalateComplaintAction, resolveComplaintAction } from "@/app/actions/complaints";
import { fmtDate } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function FileComplaintForm() {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await fileComplaintAction(subject, description);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setSubject("");
      setDescription("");
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>File a complaint</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <form onSubmit={onSubmit} className="space-y-3">
          <Field label="Subject">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} required />
          </Field>
          <Field label="Description">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} rows={4} required />
          </Field>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" variant="outline" disabled={pending}>
            Submit
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export interface ComplaintNoteView {
  id: string;
  authorName: string;
  body: string;
  createdAt: string | Date;
}

export interface ComplaintView {
  id: string;
  subject: string;
  description: string;
  status: "OPEN" | "ESCALATED" | "RESOLVED";
  createdAt: string | Date;
  memberName?: string;
  notes: ComplaintNoteView[];
}

function NoteTrail({ notes }: { notes: ComplaintNoteView[] }) {
  if (notes.length === 0) return null;
  return (
    <ul className="mt-3 space-y-2 border-t pt-3">
      {notes.map((n) => (
        <li key={n.id} className="text-sm">
          <span className="font-medium">{n.authorName}</span>
          <span className="text-muted-foreground"> · {fmtDate(n.createdAt)}</span>
          <p className="text-muted-foreground">{n.body}</p>
        </li>
      ))}
    </ul>
  );
}

function ComplaintActions({ complaint, canAddNote, canEscalate, canResolve }: { complaint: ComplaintView; canAddNote: boolean; canEscalate: boolean; canResolve: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: (id: string, note: string) => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const r = await action(complaint.id, note);
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      setNote("");
      router.refresh();
    });
  }

  if (!canAddNote && !canEscalate && !canResolve) return null;

  return (
    <div className="no-print mt-3 space-y-2 border-t pt-3">
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder={canAddNote ? "Add a note, or explain an escalation/resolution…" : "Explain why…"}
        className="text-sm"
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        {canAddNote && (
          <Button size="sm" variant="outline" disabled={pending || !note.trim()} onClick={() => run(addNoteAction)}>
            Add note
          </Button>
        )}
        {canEscalate && (
          <Button size="sm" variant="outline" disabled={pending || !note.trim()} onClick={() => run(escalateComplaintAction)}>
            Escalate
          </Button>
        )}
        {canResolve && (
          <Button size="sm" variant="outline" disabled={pending || !note.trim()} onClick={() => run(resolveComplaintAction)}>
            Resolve
          </Button>
        )}
      </div>
    </div>
  );
}

export function ComplaintList({
  complaints,
  role,
}: {
  complaints: ComplaintView[];
  /** "STAFF_TREASURER" | "STAFF_ADMIN" | "STAFF_VIEW_ONLY" | "MEMBER" — decides which actions render for each row. */
  role: "STAFF_TREASURER" | "STAFF_ADMIN" | "STAFF_VIEW_ONLY" | "MEMBER";
}) {
  if (complaints.length === 0) {
    return <p className="text-sm text-muted-foreground">No complaints to show.</p>;
  }
  return (
    <div className="space-y-3">
      {complaints.map((c) => {
        const canActOnEscalated = role === "STAFF_ADMIN";
        const isStaff = role === "STAFF_TREASURER" || role === "STAFF_ADMIN";
        const notTerminal = c.status !== "RESOLVED";
        const staffCanAct = isStaff && notTerminal && (c.status !== "ESCALATED" || canActOnEscalated);
        const memberCanEscalate = role === "MEMBER" && c.status === "OPEN";

        return (
          <Card key={c.id}>
            <CardContent className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{c.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {c.memberName && <>{c.memberName} · </>}
                    {fmtDate(c.createdAt)}
                  </p>
                </div>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-2 text-sm">{c.description}</p>
              <NoteTrail notes={c.notes} />
              <ComplaintActions
                complaint={c}
                canAddNote={staffCanAct}
                canEscalate={staffCanAct || memberCanEscalate}
                canResolve={staffCanAct}
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
