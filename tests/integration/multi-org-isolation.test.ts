import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { createUser } from "@/lib/services/auth";
import { createMember, listMembers, type MemberInput } from "@/lib/services/members";
import { createLoan, listLoans, type LoanInput } from "@/lib/services/loans";
import { createSale, listSales, type SaleInput } from "@/lib/services/sales";
import { logAudit, listAuditLog } from "@/lib/services/auditLog";
import { createScenario } from "@/lib/services/dividendScenarios";
import { declareOrRecomputeDraft, listDeclarations } from "@/lib/services/dividends";
import { createAccount, postJournalEntry, listAccounts, listJournalEntries } from "@/lib/services/ledger";
import { createApiKey, listApiKeys } from "@/lib/services/apiKeys";
import { createStaffUser, listStaffUsers } from "@/lib/services/users";
import { registerAsset, listAssets, type AssetAcquisitionInput } from "@/lib/services/assetAcquisitions";
import { saveYearClose, getYearClose, type YearCloseInput } from "@/lib/services/financials";
import { enterOrganizationContext } from "@/lib/auth/orgContext";
import type { Ctx } from "@/lib/auth/context";

/**
 * Phase 0 (prisma/schema.prisma's Organization model) gives every tenant-owned row an
 * organizationId. This suite proves two independent layers both actually isolate by org:
 *  - the explicit `organizationId: ctx.organizationId` scoping hand-added to members.ts,
 *    loans.ts, sales.ts, auditLog.ts, the dividends family (dividends.ts/dividendScenarios.ts),
 *    the general ledger (ledger.ts), and admin/platform plumbing (apiKeys.ts, users.ts);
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

function assetAcquisitionInput(fundingSourceAccountId: string, title: string): AssetAcquisitionInput {
  return {
    title,
    category: "LANDED_PROPERTY",
    acquisitionCost: 1_000_000,
    sellingPrice: 1_200_000,
    acquisitionDate: new Date("2070-01-01"),
    fundingSourceAccountId,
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
    await db.apiKey.deleteMany({ where: { label: { in: ["Multiorg Test A Key", "Multiorg Test B Key"] } } });
    await db.user.deleteMany({ where: { email: { contains: "multiorg-staff-" } } });
    await db.dividendAllocation.deleteMany({ where: { declaration: { year: { in: [2097, 2098] } } } });
    await db.dividendScenarioSnapshot.deleteMany({ where: { declaration: { year: { in: [2097, 2098] } } } });
    await db.surplusDeclaration.deleteMany({ where: { year: { in: [2097, 2098] } } });
    await db.dividendAllocationScenario.deleteMany({ where: { key: { in: ["MULTIORG_TEST_A", "MULTIORG_TEST_B"] } } });
    await db.journalEntry.deleteMany({ where: { reference: { in: ["MULTIORG-LEDGER-A", "MULTIORG-LEDGER-B"] } } });
    await db.account.deleteMany({ where: { code: { in: ["MULTIORG-TEST-A", "MULTIORG-TEST-B"] } } });
    await db.member.deleteMany({ where: { membershipNumber: { startsWith: "MULTIORG-" } } });
    await db.user.deleteMany({ where: { email: { contains: "multiorg-" } } });
    // The AssetAcquisition sub-test's registerAsset(ctxA/ctxB, ...) seeds the shared
    // DEFAULT_ACCOUNTS/ASSET_ACQUISITION_ACCOUNTS chart of accounts scoped to orgA/orgB as a side
    // effect (ensureAssetAcquisitionAccounts/ensureDefaultAccounts in ledger.ts) — Account has no
    // real FK to Organization (plain indexed column, per the schema's own comment), so deleting
    // the orgs below wouldn't cascade-clean these; delete them explicitly instead, or every run
    // of this suite leaves another org's worth of orphaned "1010"-etc. accounts behind.
    const orgScopedAccounts = await db.account.findMany({ where: { organizationId: { in: [orgA.id, orgB.id] } } });
    await db.journalEntryLine.deleteMany({ where: { accountId: { in: orgScopedAccounts.map((a) => a.id) } } });
    await db.account.deleteMany({ where: { organizationId: { in: [orgA.id, orgB.id] } } });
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

  it("scopes SurplusDeclaration create/list to the caller's organization (explicit scoping in dividends.ts)", async () => {
    // Each org needs its own 100%-of-the-pool scenario first — a freshly created test org starts
    // with none of its own; the pre-existing SAVINGS/LOAN_REPAYMENT defaults belong to whichever
    // org they were backfilled to, not to orgA/orgB.
    await createScenario(ctxA, {
      key: "MULTIORG_TEST_A",
      label: "Multiorg Test A",
      percentage: 1,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    await createScenario(ctxB, {
      key: "MULTIORG_TEST_B",
      label: "Multiorg Test B",
      percentage: 1,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });

    const declarationA = await declareOrRecomputeDraft(ctxA, { year: 2097, declaredSurplus: 100_000 });
    const declarationB = await declareOrRecomputeDraft(ctxB, { year: 2098, declaredSurplus: 200_000 });

    expect(declarationA.organizationId).toBe(orgA.id);
    expect(declarationB.organizationId).toBe(orgB.id);

    const listedByA = await listDeclarations(ctxA);
    const listedByB = await listDeclarations(ctxB);

    const idsA = listedByA.map((d) => d.id);
    const idsB = listedByB.map((d) => d.id);
    expect(idsA).toContain(declarationA.id);
    expect(idsA).not.toContain(declarationB.id);
    expect(idsB).toContain(declarationB.id);
    expect(idsB).not.toContain(declarationA.id);

    // Clean up immediately rather than waiting for this file's own afterAll: these two scenarios
    // are active and 100%-weighted, so any OTHER test file's unscoped (no-org-context) read of
    // activeScenariosSum/listScenarios — which, same as every other model in this plan, applies no
    // filter at all when the caller has no organizationId — would see them too and wrongly sum
    // above 100%. Deleting them here, not in afterAll, keeps that cross-file exposure window as
    // short as possible instead of spanning this whole file's remaining tests.
    await db.dividendScenarioSnapshot.deleteMany({ where: { declaration: { year: { in: [2097, 2098] } } } });
    await db.surplusDeclaration.deleteMany({ where: { year: { in: [2097, 2098] } } });
    await db.dividendAllocationScenario.deleteMany({ where: { key: { in: ["MULTIORG_TEST_A", "MULTIORG_TEST_B"] } } });
  });

  it("lets two organizations reuse the same SurplusDeclaration.year, DividendAllocationScenario.key, and DividendClaim.claimReference, but still rejects a duplicate within one org (rescoped business keys, multi-org Phase 1 Stage A batch 2)", async () => {
    const scenarioA = await createScenario(ctxA, {
      key: "MULTIORG-SHARED-SCENARIO",
      label: "Shared Scenario A",
      percentage: 1,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    const scenarioB = await createScenario(ctxB, {
      key: "MULTIORG-SHARED-SCENARIO",
      label: "Shared Scenario B",
      percentage: 1,
      calculationBasis: "SAVINGS_TOTAL",
      inactiveMemberTreatment: "EXCLUDE",
      newJoinerTreatment: "PRORATE",
    });
    expect(scenarioA.organizationId).toBe(orgA.id);
    expect(scenarioB.organizationId).toBe(orgB.id);
    expect(scenarioA.key).toBe("MULTIORG-SHARED-SCENARIO");
    expect(scenarioB.key).toBe("MULTIORG-SHARED-SCENARIO");
    // createScenario has no duplicate-key guard of its own (unlike createMember/createAccount) —
    // it relies entirely on the DB's compound unique index, so assert that directly.
    await expect(
      db.dividendAllocationScenario.create({
        data: { key: "MULTIORG-SHARED-SCENARIO", label: "Duplicate", percentage: 1, calculationBasis: "SAVINGS_TOTAL", organizationId: orgA.id },
      }),
    ).rejects.toThrow();

    const declarationA = await declareOrRecomputeDraft(ctxA, { year: 2099, declaredSurplus: 50_000 });
    const declarationB = await declareOrRecomputeDraft(ctxB, { year: 2099, declaredSurplus: 75_000 });
    expect(declarationA.organizationId).toBe(orgA.id);
    expect(declarationB.organizationId).toBe(orgB.id);
    expect(declarationA.year).toBe(2099);
    expect(declarationB.year).toBe(2099);
    // declareOrRecomputeDraft recomputes a second call for the same (org, year) by deleting and
    // recreating the DRAFT (see dividends.ts) rather than rejecting it or updating in place — the
    // id changes, but confirm it's orgA's own row being replaced, not orgB's.
    const recomputedA = await declareOrRecomputeDraft(ctxA, { year: 2099, declaredSurplus: 60_000 });
    expect(recomputedA.organizationId).toBe(orgA.id);
    expect(recomputedA.id).not.toBe(declarationA.id);
    expect(recomputedA.id).not.toBe(declarationB.id);
    const declarationBUntouched = await db.surplusDeclaration.findUniqueOrThrow({ where: { id: declarationB.id } });
    expect(declarationBUntouched.declaredSurplus.toNumber()).toBe(75_000);

    const memberA = await createMember(ctxA, memberInput("MULTIORG-DIV-001", "Org A Dividend Member"));
    const memberB = await createMember(ctxB, memberInput("MULTIORG-DIV-001", "Org B Dividend Member"));
    // DividendClaim.claimReference is nullable and generated from a globally-unique member id plus
    // a timestamp (see claimReference() in dividendClaims.ts), so two real claims colliding on the
    // same string is already vanishingly unlikely — this goes straight to the DB to prove the
    // compound unique index itself is scoped per-org, the same way the DividendAllocationScenario
    // check above does, since there's no public API for creating a claim with a chosen reference.
    const claimA = await db.dividendClaim.create({
      data: { declarationId: recomputedA.id, memberId: memberA.id, organizationId: orgA.id, claimReference: "MULTIORG-SHARED-CLAIMREF" },
    });
    const claimB = await db.dividendClaim.create({
      data: { declarationId: declarationB.id, memberId: memberB.id, organizationId: orgB.id, claimReference: "MULTIORG-SHARED-CLAIMREF" },
    });
    expect(claimA.organizationId).toBe(orgA.id);
    expect(claimB.organizationId).toBe(orgB.id);
    await expect(
      db.dividendClaim.create({
        data: { declarationId: recomputedA.id, memberId: memberA.id, organizationId: orgA.id, claimReference: "MULTIORG-SHARED-CLAIMREF" },
      }),
    ).rejects.toThrow();

    await db.dividendClaim.deleteMany({ where: { claimReference: "MULTIORG-SHARED-CLAIMREF" } });
    await db.member.deleteMany({ where: { membershipNumber: "MULTIORG-DIV-001" } });
    await db.dividendAllocation.deleteMany({ where: { declaration: { year: 2099 } } });
    await db.dividendScenarioSnapshot.deleteMany({ where: { declaration: { year: 2099 } } });
    await db.surplusDeclaration.deleteMany({ where: { year: 2099 } });
    await db.dividendAllocationScenario.deleteMany({ where: { key: "MULTIORG-SHARED-SCENARIO" } });
  });

  it("scopes Account/JournalEntry create/list to the caller's organization (explicit scoping in ledger.ts)", async () => {
    // Account.code is now unique per-organization (multi-org Phase 1, Stage A) rather than
    // globally — still giving each org its own uniquely-coded account here, since this test is
    // about list/read scoping, not business-key reuse (see the dedicated sub-test below for that).
    const accountA = await createAccount(ctxA, { code: "MULTIORG-TEST-A", name: "Multiorg Test A Cash", type: "ASSET" });
    const accountB = await createAccount(ctxB, { code: "MULTIORG-TEST-B", name: "Multiorg Test B Cash", type: "ASSET" });

    expect(accountA.organizationId).toBe(orgA.id);
    expect(accountB.organizationId).toBe(orgB.id);

    const listedAccountsByA = await listAccounts(ctxA);
    const listedAccountsByB = await listAccounts(ctxB);
    const accountIdsA = listedAccountsByA.map((a) => a.id);
    const accountIdsB = listedAccountsByB.map((a) => a.id);
    expect(accountIdsA).toContain(accountA.id);
    expect(accountIdsA).not.toContain(accountB.id);
    expect(accountIdsB).toContain(accountB.id);
    expect(accountIdsB).not.toContain(accountA.id);

    const entryA = await postJournalEntry(ctxA, {
      entryDate: new Date("2070-01-01"),
      reference: "MULTIORG-LEDGER-A",
      memo: "Multiorg Test A entry",
      lines: [
        { accountId: accountA.id, debit: 100, credit: 0 },
        { accountId: accountA.id, debit: 0, credit: 100 },
      ],
    });
    const entryB = await postJournalEntry(ctxB, {
      entryDate: new Date("2070-01-01"),
      reference: "MULTIORG-LEDGER-B",
      memo: "Multiorg Test B entry",
      lines: [
        { accountId: accountB.id, debit: 200, credit: 0 },
        { accountId: accountB.id, debit: 0, credit: 200 },
      ],
    });

    expect(entryA.organizationId).toBe(orgA.id);
    expect(entryB.organizationId).toBe(orgB.id);

    const listedEntriesByA = await listJournalEntries(ctxA);
    const listedEntriesByB = await listJournalEntries(ctxB);
    const entryIdsA = listedEntriesByA.map((e) => e.id);
    const entryIdsB = listedEntriesByB.map((e) => e.id);
    expect(entryIdsA).toContain(entryA.id);
    expect(entryIdsA).not.toContain(entryB.id);
    expect(entryIdsB).toContain(entryB.id);
    expect(entryIdsB).not.toContain(entryA.id);

    // Clean up immediately rather than waiting for this file's own afterAll — same reasoning as
    // the SurplusDeclaration test above: an unscoped read elsewhere (e.g. getLedgerTrialBalance
    // called with a legacy no-org Ctx) would otherwise pick up these test entries for as long as
    // this file's remaining tests run.
    await db.journalEntry.deleteMany({ where: { reference: { in: ["MULTIORG-LEDGER-A", "MULTIORG-LEDGER-B"] } } });
    await db.account.deleteMany({ where: { code: { in: ["MULTIORG-TEST-A", "MULTIORG-TEST-B"] } } });
  });

  it("lets two organizations reuse the same Member.membershipNumber/Account.code, but still rejects a duplicate within one org (rescoped business keys, multi-org Phase 1 Stage A)", async () => {
    const memberA = await createMember(ctxA, memberInput("MULTIORG-SHARED-001", "Org A Shared Member"));
    const memberB = await createMember(ctxB, memberInput("MULTIORG-SHARED-001", "Org B Shared Member"));
    expect(memberA.organizationId).toBe(orgA.id);
    expect(memberB.organizationId).toBe(orgB.id);
    expect(memberA.membershipNumber).toBe("MULTIORG-SHARED-001");
    expect(memberB.membershipNumber).toBe("MULTIORG-SHARED-001");

    await expect(createMember(ctxA, memberInput("MULTIORG-SHARED-001", "Org A Duplicate Member"))).rejects.toThrow(/already in use/);

    const accountA = await createAccount(ctxA, { code: "MULTIORG-SHARED-ACCT", name: "Org A Shared Account", type: "ASSET" });
    const accountB = await createAccount(ctxB, { code: "MULTIORG-SHARED-ACCT", name: "Org B Shared Account", type: "ASSET" });
    expect(accountA.organizationId).toBe(orgA.id);
    expect(accountB.organizationId).toBe(orgB.id);
    expect(accountA.code).toBe("MULTIORG-SHARED-ACCT");
    expect(accountB.code).toBe("MULTIORG-SHARED-ACCT");

    await expect(createAccount(ctxA, { code: "MULTIORG-SHARED-ACCT", name: "Org A Duplicate Account", type: "ASSET" })).rejects.toThrow();

    await db.member.deleteMany({ where: { membershipNumber: "MULTIORG-SHARED-001" } });
    await db.account.deleteMany({ where: { code: "MULTIORG-SHARED-ACCT" } });
  });

  it("lets two organizations reuse the same FinancialYearClose.year and DeductionScheduleRun.month, but still rejects a duplicate within one org (rescoped business keys, multi-org Phase 1 Stage A batch 3)", async () => {
    const yearCloseInput: Omit<YearCloseInput, "year"> = {
      salesOfCommodities: 0,
      purchasesOfCommodities: 0,
      closingStock: 0,
      landLoanBalance: 0,
      landInterestIncome: 0,
      landDepositBalance: 0,
      otherLoanBalance: 0,
      membersSpecialSavingsBalance: 0,
    };
    const closeA = await saveYearClose(ctxA, { year: 2095, ...yearCloseInput });
    const closeB = await saveYearClose(ctxB, { year: 2095, ...yearCloseInput });
    expect(closeA.organizationId).toBe(orgA.id);
    expect(closeB.organizationId).toBe(orgB.id);
    expect(closeA.year).toBe(2095);
    expect(closeB.year).toBe(2095);

    const fetchedA = await getYearClose(ctxA, 2095);
    const fetchedB = await getYearClose(ctxB, 2095);
    expect(fetchedA?.id).toBe(closeA.id);
    expect(fetchedB?.id).toBe(closeB.id);

    // saveYearClose has no duplicate-key guard of its own (it upserts in place, see financials.ts)
    // — a second call for the same (org, year) must update orgA's own row, not create another.
    const resavedA = await saveYearClose(ctxA, { year: 2095, ...yearCloseInput, closingStock: 500 });
    expect(resavedA.id).toBe(closeA.id);
    expect(resavedA.closingStock.toNumber()).toBe(500);
    const closeBUntouched = await db.financialYearClose.findUniqueOrThrow({ where: { id: closeB.id } });
    expect(closeBUntouched.closingStock.toNumber()).toBe(0);

    // DeductionScheduleRun has no public creation path that's side-effect-free (postSchedule also
    // posts ledger entries and updates loan balances) — go straight to the DB to prove the
    // compound unique index itself is scoped per-org, same reasoning as the DividendClaim check
    // in the batch 2 sub-test above.
    const sharedMonth = new Date(Date.UTC(2095, 0, 1));
    const runA = await db.deductionScheduleRun.create({
      data: { month: sharedMonth, organizationId: orgA.id, postedById: ctxA.userId, memberCount: 0, totalSavings: 0, totalLoanRepayment: 0, totalDeduction: 0 },
    });
    const runB = await db.deductionScheduleRun.create({
      data: { month: sharedMonth, organizationId: orgB.id, postedById: ctxB.userId, memberCount: 0, totalSavings: 0, totalLoanRepayment: 0, totalDeduction: 0 },
    });
    expect(runA.organizationId).toBe(orgA.id);
    expect(runB.organizationId).toBe(orgB.id);
    await expect(
      db.deductionScheduleRun.create({
        data: { month: sharedMonth, organizationId: orgA.id, postedById: ctxA.userId, memberCount: 0, totalSavings: 0, totalLoanRepayment: 0, totalDeduction: 0 },
      }),
    ).rejects.toThrow();

    await db.deductionScheduleRun.deleteMany({ where: { month: sharedMonth } });
    await db.financialYearClose.deleteMany({ where: { year: 2095 } });
  });

  it("scopes AssetAcquisition create/list to the caller's organization (explicit scoping in assetAcquisitions.ts)", async () => {
    // Each org gets its own funding-source Account — not required anymore (Account.code is
    // per-org now), but keeps this test's fixtures independent of the one above.
    const fundingAccountA = await createAccount(ctxA, { code: "MULTIORG-ASSET-A", name: "Multiorg Asset Test A Bank", type: "ASSET" });
    const fundingAccountB = await createAccount(ctxB, { code: "MULTIORG-ASSET-B", name: "Multiorg Asset Test B Bank", type: "ASSET" });

    const assetA = await registerAsset(ctxA, assetAcquisitionInput(fundingAccountA.id, "Multiorg Test A Asset"));
    const assetB = await registerAsset(ctxB, assetAcquisitionInput(fundingAccountB.id, "Multiorg Test B Asset"));

    expect(assetA.organizationId).toBe(orgA.id);
    expect(assetB.organizationId).toBe(orgB.id);

    const listedByA = await listAssets(ctxA);
    const listedByB = await listAssets(ctxB);
    const idsA = listedByA.map((a) => a.id);
    const idsB = listedByB.map((a) => a.id);
    expect(idsA).toContain(assetA.id);
    expect(idsA).not.toContain(assetB.id);
    expect(idsB).toContain(assetB.id);
    expect(idsB).not.toContain(assetA.id);

    await db.assetUnit.deleteMany({ where: { assetId: { in: [assetA.id, assetB.id] } } });
    await db.assetAcquisition.deleteMany({ where: { id: { in: [assetA.id, assetB.id] } } });
    await db.account.deleteMany({ where: { code: { in: ["MULTIORG-ASSET-A", "MULTIORG-ASSET-B"] } } });
  });

  it("scopes ApiKey create/list to the caller's organization (explicit scoping in apiKeys.ts)", async () => {
    const keyA = await createApiKey(ctxA, "Multiorg Test A Key");
    const keyB = await createApiKey(ctxB, "Multiorg Test B Key");

    const listedByA = await listApiKeys(ctxA);
    const listedByB = await listApiKeys(ctxB);
    const idsA = listedByA.map((k) => k.id);
    const idsB = listedByB.map((k) => k.id);
    expect(idsA).toContain(keyA.id);
    expect(idsA).not.toContain(keyB.id);
    expect(idsB).toContain(keyB.id);
    expect(idsB).not.toContain(keyA.id);

    await db.apiKey.deleteMany({ where: { id: { in: [keyA.id, keyB.id] } } });
  });

  it("scopes staff User create/list to the caller's organization (explicit scoping in users.ts)", async () => {
    const staffA = await createStaffUser(ctxA, {
      email: "multiorg-staff-a@test.local",
      password: "Password123!",
      name: "Org A Staff",
      role: "SECRETARY",
    });
    const staffB = await createStaffUser(ctxB, {
      email: "multiorg-staff-b@test.local",
      password: "Password123!",
      name: "Org B Staff",
      role: "SECRETARY",
    });

    expect(staffA.organizationId).toBe(orgA.id);
    expect(staffB.organizationId).toBe(orgB.id);

    const listedByA = await listStaffUsers(ctxA);
    const listedByB = await listStaffUsers(ctxB);
    const idsA = listedByA.map((u) => u.id);
    const idsB = listedByB.map((u) => u.id);
    expect(idsA).toContain(staffA.id);
    expect(idsA).not.toContain(staffB.id);
    expect(idsB).toContain(staffB.id);
    expect(idsB).not.toContain(staffA.id);

    await db.user.deleteMany({ where: { id: { in: [staffA.id, staffB.id] } } });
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
