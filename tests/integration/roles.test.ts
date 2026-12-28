import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { can, ForbiddenError } from "@/lib/auth/permissions";
import { listAccounts, postJournalEntry, createAccount } from "@/lib/services/ledger";
import { listPendingLoans } from "@/lib/services/loans";
import type { Ctx } from "@/lib/auth/context";

describe("New staff roles — permission sets", () => {
  it("Secretary: can view and manage members, cannot touch money or the ledger", () => {
    expect(can("SECRETARY", "member.view")).toBe(true);
    expect(can("SECRETARY", "member.manage")).toBe(true);
    expect(can("SECRETARY", "complaint.view")).toBe(true);
    expect(can("SECRETARY", "complaint.manage")).toBe(false);
    expect(can("SECRETARY", "loan.manage")).toBe(false);
    expect(can("SECRETARY", "ledger.view")).toBe(false);
    expect(can("SECRETARY", "dividend.view")).toBe(false);
    expect(can("SECRETARY", "settings.manage")).toBe(false);
  });

  it("Committee/Board member: broad view access, no manage or audit permissions", () => {
    expect(can("COMMITTEE", "loan.view")).toBe(true);
    expect(can("COMMITTEE", "sale.view")).toBe(true);
    expect(can("COMMITTEE", "dividend.view")).toBe(true);
    expect(can("COMMITTEE", "ledger.view")).toBe(true);
    expect(can("COMMITTEE", "loan.manage")).toBe(false);
    expect(can("COMMITTEE", "approvals.manage")).toBe(false);
    expect(can("COMMITTEE", "audit.view")).toBe(false);
  });

  it("Branch/Unit officer: can manage members/loans/contributions and approve, not dividends/ledger/settings", () => {
    expect(can("BRANCH_OFFICER", "member.manage")).toBe(true);
    expect(can("BRANCH_OFFICER", "loan.manage")).toBe(true);
    expect(can("BRANCH_OFFICER", "contribution.manage")).toBe(true);
    expect(can("BRANCH_OFFICER", "approvals.manage")).toBe(true);
    expect(can("BRANCH_OFFICER", "schedule.post")).toBe(true);
    expect(can("BRANCH_OFFICER", "sale.manage")).toBe(false);
    expect(can("BRANCH_OFFICER", "dividend.view")).toBe(false);
    expect(can("BRANCH_OFFICER", "ledger.view")).toBe(false);
    expect(can("BRANCH_OFFICER", "settings.manage")).toBe(false);
  });

  it("Auditor: read-only everywhere, including the audit log, no manage permissions at all", () => {
    expect(can("AUDITOR", "audit.view")).toBe(true);
    expect(can("AUDITOR", "ledger.view")).toBe(true);
    expect(can("AUDITOR", "dividend.view")).toBe(true);
    expect(can("AUDITOR", "member.manage")).toBe(false);
    expect(can("AUDITOR", "loan.manage")).toBe(false);
    expect(can("AUDITOR", "approvals.manage")).toBe(false);
    expect(can("AUDITOR", "ledger.manage")).toBe(false);
  });
});

describe("New staff roles — enforced end to end", () => {
  let secretaryCtx: Ctx;
  let committeeCtx: Ctx;
  let branchOfficerCtx: Ctx;
  let auditorCtx: Ctx;

  beforeAll(async () => {
    await db.user.deleteMany({ where: { email: { contains: "role-" } } });
    const secretary = await createUser({ email: "role-secretary@test.local", password: "Password123!", name: "Role Secretary", role: "SECRETARY" });
    secretaryCtx = { userId: secretary.id, role: "SECRETARY", name: secretary.name, email: secretary.email };
    const committee = await createUser({ email: "role-committee@test.local", password: "Password123!", name: "Role Committee", role: "COMMITTEE" });
    committeeCtx = { userId: committee.id, role: "COMMITTEE", name: committee.name, email: committee.email };
    const branchOfficer = await createUser({ email: "role-branchofficer@test.local", password: "Password123!", name: "Role Branch Officer", role: "BRANCH_OFFICER" });
    branchOfficerCtx = { userId: branchOfficer.id, role: "BRANCH_OFFICER", name: branchOfficer.name, email: branchOfficer.email };
    const auditor = await createUser({ email: "role-auditor@test.local", password: "Password123!", name: "Role Auditor", role: "AUDITOR" });
    auditorCtx = { userId: auditor.id, role: "AUDITOR", name: auditor.name, email: auditor.email };
  }, 60000); // four sequential bcrypt hashes + DB writes can exceed the global 30s hook timeout under load

  afterAll(async () => {
    await db.user.deleteMany({ where: { email: { contains: "role-" } } });
    await db.$disconnect();
  });

  it("round-trips every new role through the database", async () => {
    for (const ctx of [secretaryCtx, committeeCtx, branchOfficerCtx, auditorCtx]) {
      const stored = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
      expect(stored.role).toBe(ctx.role);
    }
  });

  it("Secretary and Auditor cannot post a journal entry; Committee cannot either", async () => {
    const accounts = await listAccounts(auditorCtx); // Auditor has ledger.view, just not ledger.manage
    const bank = accounts.find((a) => a.code === "1010")!;
    const income = accounts.find((a) => a.code === "4090")!;
    const lines = [
      { accountId: bank.id, debit: 10, credit: 0 },
      { accountId: income.id, debit: 0, credit: 10 },
    ];

    await expect(postJournalEntry(secretaryCtx, { entryDate: "2026-01-01", memo: "x", lines })).rejects.toThrow(ForbiddenError);
    await expect(postJournalEntry(committeeCtx, { entryDate: "2026-01-01", memo: "x", lines })).rejects.toThrow(ForbiddenError);
    await expect(postJournalEntry(auditorCtx, { entryDate: "2026-01-01", memo: "x", lines })).rejects.toThrow(ForbiddenError);
    await expect(createAccount(branchOfficerCtx, { code: "9900", name: "x", type: "ASSET" })).rejects.toThrow(ForbiddenError);
  });

  it("Auditor can view the chart of accounts despite not being able to post", async () => {
    const accounts = await listAccounts(auditorCtx);
    expect(accounts.length).toBeGreaterThan(0);
  });

  it("Branch Officer has approvals.manage for loan approval, Committee does not", async () => {
    await expect(listPendingLoans(committeeCtx)).rejects.toThrow(ForbiddenError);
    await expect(listPendingLoans(branchOfficerCtx)).resolves.toBeDefined();
  });
});
