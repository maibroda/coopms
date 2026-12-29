"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createStaffUserAction, setStaffUserStatusAction } from "@/app/actions/users";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";

export function CreateStaffUserForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const v = Object.fromEntries(fd.entries());
    startTransition(async () => {
      const result = await createStaffUserAction(v);
      if (!result.ok) return setError(result.error ?? "Something went wrong.");
      (e.target as HTMLFormElement).reset();
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" required placeholder="Full name" className="w-48" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required placeholder="name@coop.test" className="w-56" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="role">Role</Label>
        <Select id="role" name="role" defaultValue="SECRETARY" className="w-40">
          <option value="ADMIN">Admin</option>
          <option value="TREASURER">Treasurer</option>
          <option value="SECRETARY">Secretary</option>
          <option value="COMMITTEE">Committee</option>
          <option value="BRANCH_OFFICER">Branch Officer</option>
          <option value="AUDITOR">Auditor</option>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="password">Initial password</Label>
        <Input id="password" name="password" type="text" required minLength={8} placeholder="At least 8 characters" className="w-48" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create account"}
      </Button>
      {error && <p className="w-full text-sm text-destructive">{error}</p>}
      <p className="w-full text-xs text-muted-foreground">
        Relay this password to them yourself, outside the app — it isn&apos;t shown again after this form submits.
      </p>
    </form>
  );
}

export function StaffUserStatusButton({ id, status }: { id: string; status: "ACTIVE" | "INACTIVE" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const next = status === "ACTIVE" ? "INACTIVE" : "ACTIVE";

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const r = await setStaffUserStatusAction(id, next);
            if (!r.ok) return setError(r.error ?? "Something went wrong.");
            router.refresh();
          });
        }}
      >
        {pending ? "…" : status === "ACTIVE" ? "Deactivate" : "Reactivate"}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
