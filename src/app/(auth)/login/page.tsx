import Link from "next/link";
import { redirect } from "next/navigation";
import { Landmark } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { landingPath } from "@/lib/auth/permissions";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  const ctx = await getSession();
  if (ctx) redirect(landingPath(ctx.role));
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[32rem] w-[32rem] -translate-x-1/2 rounded-full bg-emerald-500/20 blur-3xl"
      />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 text-center text-white">
          <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/20 ring-1 ring-emerald-400/30">
            <Landmark className="h-6 w-6 text-emerald-300" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Cooperative Management System</h1>
          <p className="mt-1 text-sm text-slate-400">Contributions, loans, purchases & payroll deductions</p>
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-black/5">
          <LoginForm />
        </div>
        <p className="mt-4 text-center text-sm text-slate-400">
          <Link href="/forgot-password" className="text-white underline underline-offset-2 hover:text-emerald-300">
            Forgot your password?
          </Link>
        </p>
        <p className="mt-2 text-center text-sm text-slate-400">
          A member who hasn&apos;t set a password yet?{" "}
          <Link href="/signup" className="text-white underline underline-offset-2 hover:text-emerald-300">
            Activate your account
          </Link>
        </p>
        <div className="mt-6 rounded-xl border border-slate-700/60 bg-white/[0.03] p-3 text-xs text-slate-400">
          <p className="mb-1 font-medium text-slate-300">Demo accounts (password: Password123!)</p>
          <ul className="grid grid-cols-1 gap-0.5">
            <li>admin@coop.test — Admin</li>
            <li>treasurer@coop.test — Treasurer</li>
            <li>secretary@coop.test — Secretary</li>
            <li>committee@coop.test — Committee / Board member</li>
            <li>branchofficer@coop.test — Branch/Unit officer</li>
            <li>auditor@coop.test — Auditor</li>
            <li>member1@coop.test — Member self-service</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
