import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember, listMembers, type MemberInput } from "@/lib/services/members";
import { createLoan, listLoans, type LoanInput } from "@/lib/services/loans";
import { createSale, listSales, type SaleInput } from "@/lib/services/sales";
import { logAudit, listAuditLog } from "@/lib/services/auditLog";
import { enterOrganizationContext } from "@/lib/auth/orgContext";
import type { Ctx } from "@/lib/auth/context";

/**
 * Phase 0 (prisma/schema.prisma's Organization model) gives every tenant-owned row an
 * organizationId. This suite proves two independent layers both actually isolate by org:
 *  - the explicit `organizationId: ctx.organizationId` scoping hand-added to members.ts,
 *    loans.ts, sales.ts and auditLog.ts;
 *  - the Prisma Client Extension in lib/db.ts, which auto-scopes every OTHER tenant model via
 *    AsyncLocalStorage — proven here against Contribution, a model nothing in this suite's hand
 *    edits touch directly.
 */
function memberInput(membershipNumber: string, fullName: string): MemberInput {
  const [firstName, ...rest] = fullName.split(" ");
  return {
    membershipNumber,
    firstName,
    lastName: rest.join(" ") || "Test",
    gender: "OTHER",
    houseAddress: "1 Test Street",
    region: "LAGOS",
    nextOfKinName: "Next Of Kin",
    nextOfKinAddress: "1 Test Street",
    nextOfKinPhone: "08000000000",
    dateJoined: "2020-01-01",
    monthlyContribution: 1000,
    openingSavingsBalance: 10_000_000,
  };
}

function loanInput(memberId: string): LoanInput {
  return {
    memberId,
    loanAmount: 5_000,
    interestRate: 10,
    durationMonths: 6,
    repaymentType: "REDUCING",
    startMonth: "2070-01-01",
  };
}

function saleInput(memberId: string): SaleInput {
  return {
    memberId,
    itemName: "Test Appliance",
    category: "APPLIANCE",
    cost: 5_000,
    interestRate: 5,
    durationMonths: 6,
    startMonth: "2070-01-01",
  };
}

describe("Multi-org Phase 0: cross-tenant isolation", () => {
  let orgA: { id: string };
  let orgB: { id: string };
  let ctxA: Ctx;
  let ctxB: Ctx;

  beforeAll(async () => {
    await db.organization.deleteMany({ where: { slug: { in: ["multiorg-test-a", "multiorg-test-b"] } } });
    await db.user.deleteMany({ where: { email: { contains: "multiorg-" } } });

    orgA = await db.organization.create({ data: { name: "Multiorg Test Org A", slug: "multiorg-test-a" } });
    orgB = await db.organization.create({ data: { name: "Multiorg Test Org B", slug: "multiorg-test-b" } });

    const adminA = await createUser({ email: "multiorg-admin-a@test.local", password: "Password123!", name: "Org A Admin", role: "ADMIN" });
    const adminB = await createUser({ email: "multiorg-admin-b@test.local", password: "Password123!", name: "Org B Admin", role: "ADMIN" });
    await db.user.update({ where: { id: adminA.id }, data: { organizationId: orgA.id } });
    await db.user.update({ where: { id: adminB.id }, data: { organizationId: orgB.id } });

    ctxA = { userId: adminA.id, role: "ADMIN", name: adminA.name, email: adminA.email, organizationId: orgA.id, isSuperuser: false };
    ctxB = { userId: adminB.id, role: "ADMIN", name: adminB.name, email: adminB.email, organizationId: orgB.id, isSuperuser: false };

    // Product Sales runs as a seasonal window — make sure it's open for the sale-scoping test below.
    await db.cooperativeSettings.updateMany({ data: { productSalesOpen: true } });
  });

  afterAll(async () => {
    await db.productSale.deleteMany({ where: { member: { membershipNumber: { startsWith: "MULTIORG-" } } } });
    await db.loan.deleteMany({ where: { member: { membershipNumber: { startsWith: "MULTIORG-" } } } });
    await db.contribution.deleteMany({ where: { member: { membershipNumber: { startsWith: "MULTIORG-" } } } });
    await db.auditLog.deleteMany({ where: { entityType: "MultiorgTestMarker" } });
    await db.member.deleteMany({ where: { membershipNumber: { startsWith: "MULTIORG-" } } });
    await db.user.deleteMany({ where: { email: { contains: "multiorg-" } } });
    await db.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });
    await db.$disconnect();
  });

  it("scopes Member create/list to the caller's organization (explicit scoping in members.ts)", async () => {
    const memberA = await createMember(ctxA, memberInput("MULTIORG-A-001", "Org A Member"));
    const memberB = await createMember(ctxB, memberInput("MULTIORG-B-001", "Org B Member"));

    expect(memberA.organizationId).toBe(orgA.id);
    expect(memberB.organizationId).toBe(orgB.id);

    const listedByA = await listMembers(ctxA, { q: "MULTIORG-" });
    const listedByB = await listMembers(ctxB, { q: "MULTIORG-" });

    const idsA = listedByA.map((m) => m.id);
    const idsB = listedByB.map((m) => m.id);
    expect(idsA).toContain(memberA.id);
    expect(idsA).not.toContain(memberB.id);
    expect(idsB).toContain(memberB.id);
    expect(idsB).not.toContain(memberA.id);
  });

  it("scopes Loan create/list to the caller's organization (explicit scoping in loans.ts)", async () => {
    const memberA = await createMember(ctxA, memberInput("MULTIORG-A-002", "Org A Loan Member"));
    const memberB = await createMember(ctxB, memberInput("MULTIORG-B-002", "Org B Loan Member"));

    const loanA = await createLoan(ctxA, loanInput(memberA.id));
    const loanB = await createLoan(ctxB, loanInput(memberB.id));

    expect(loanA.organizationId).toBe(orgA.id);
    expect(loanB.organizationId).toBe(orgB.id);

    const listedByA = await listLoans(ctxA, {});
    const listedByB = await listLoans(ctxB, {});

    const idsA = listedByA.map((l) => l.id);
    const idsB = listedByB.map((l) => l.id);
    expect(idsA).toContain(loanA.id);
    expect(idsA).not.toContain(loanB.id);
    expect(idsB).toContain(loanB.id);
    expect(idsB).not.toContain(loanA.id);
  });

  it("scopes ProductSale create/list to the caller's organization (explicit scoping in sales.ts)", async () => {
    const memberA = await createMember(ctxA, memberInput("MULTIORG-A-004", "Org A Sale Member"));
    const memberB = await createMember(ctxB, memberInput("MULTIORG-B-004", "Org B Sale Member"));

    const saleA = await createSale(ctxA, saleInput(memberA.id));
    const saleB = await createSale(ctxB, saleInput(memberB.id));

    expect(saleA.organizationId).toBe(orgA.id);
    expect(saleB.organizationId).toBe(orgB.id);

    const listedByA = await listSales(ctxA, {});
    const listedByB = await listSales(ctxB, {});

    const idsA = listedByA.map((s) => s.id);
    const idsB = listedByB.map((s) => s.id);
    expect(idsA).toContain(saleA.id);
    expect(idsA).not.toContain(saleB.id);
    expect(idsB).toContain(saleB.id);
    expect(idsB).not.toContain(saleA.id);
  });

  it("scopes AuditLog create/list to the caller's organization (explicit scoping in auditLog.ts)", async () => {
    await logAudit(ctxA, { action: "MULTIORG_MARKER", entityType: "MultiorgTestMarker", entityId: "a" });
    await logAudit(ctxB, { action: "MULTIORG_MARKER", entityType: "MultiorgTestMarker", entityId: "b" });

    const seenByA = await listAuditLog(ctxA, { entityType: "MultiorgTestMarker" });
    const seenByB = await listAuditLog(ctxB, { entityType: "MultiorgTestMarker" });

    expect(seenByA.map((r) => r.entityId)).toEqual(["a"]);
    expect(seenByB.map((r) => r.entityId)).toEqual(["b"]);
  });

  it("auto-scopes an untouched model (Contribution) via the Prisma extension's AsyncLocalStorage context, with no explicit filter", async () => {
    const memberA = await createMember(ctxA, memberInput("MULTIORG-A-003", "Org A Contribution Member"));
    const memberB = await createMember(ctxB, memberInput("MULTIORG-B-003", "Org B Contribution Member"));
    const month = new Date("2070-06-01");

    enterOrganizationContext(orgA.id);
    const contribA = await db.contribution.create({ data: { memberId: memberA.id, month, amount: 123.45 } });
    expect(contribA.organizationId).toBe(orgA.id);

    enterOrganizationContext(orgB.id);
    const contribB = await db.contribution.create({ data: { memberId: memberB.id, month, amount: 678.9 } });
    expect(contribB.organizationId).toBe(orgB.id);

    enterOrganizationContext(orgA.id);
    const seenByA = await db.contribution.findMany({ where: { month } });
    const idsA = seenByA.map((c) => c.id);
    expect(idsA).toContain(contribA.id);
    expect(idsA).not.toContain(contribB.id);

    enterOrganizationContext(orgB.id);
    const seenByB = await db.contribution.findMany({ where: { month } });
    const idsB = seenByB.map((c) => c.id);
    expect(idsB).toContain(contribB.id);
    expect(idsB).not.toContain(contribA.id);
  });
});
