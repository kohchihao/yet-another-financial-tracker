/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import type { StatementInput } from "../lib/statements/schema";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { apiKeyScope } from "./lib/apiKeys";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

// UOB PPV, December: 148.00 + 3,001.85 + 12.40 - 1,480.00 - 39.90 = 1,642.35
function payload(overrides: Partial<StatementInput> = {}): StatementInput {
  return {
    card: { issuer: "UOB", last4: "4821" },
    statementMonth: "2026-12",
    periodStart: "2026-11-16",
    periodEnd: "2026-12-15",
    printedTotal: "1,642.35",
    source: { kind: "pdf", sha256: "a".repeat(64), filename: "uob-2026-12.pdf" },
    rows: [
      { txnDate: "2026-12-07", description: "KAIZEN STUDIOS PTE LTD", amount: "148.00", kind: "purchase", category: "Shopping" },
      { txnDate: "2026-12-03", description: "SHOPEE SINGAPORE MP", amount: "3,001.85", kind: "purchase", category: "Shopping" },
      { txnDate: "2026-12-12", postDate: "2026-12-13", description: "GRAB* RIDES SINGAPORE", amount: "12.40", kind: "purchase", category: "Transport" },
      { txnDate: "2026-12-04", description: "PAYMENT - THANK YOU", amount: "-1,480.00", kind: "payment", category: "Other" },
      { txnDate: "2026-12-08", description: "UNIQLO ION · REFUND", amount: "-39.90", kind: "refund", category: "Shopping" },
    ],
    ...overrides,
  };
}

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    await ctx.db.insert("cards", { userId, issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV", sortOrder: 0 });
    return userId;
  });
  const counts = () =>
    t.run(async (ctx) => ({
      statements: (await ctx.db.query("statements").collect()).length,
      rows: (await ctx.db.query("spendRows").collect()).length,
    }));
  const rowsOf = (statementId: Id<"statements">) =>
    t.run((ctx) =>
      ctx.db.query("spendRows").withIndex("by_statementId", (q) => q.eq("statementId", statementId)).collect(),
    );
  const importOk = async () => {
    const result = await t.mutation(internal.statements.importStatement, { userId, payload: payload() });
    if (!result.ok || result.status !== "imported") throw new Error(JSON.stringify(result));
    return result.statementId;
  };
  return { t, userId, counts, rowsOf, importOk };
}

test("import stores the statement and its rows in cents", async () => {
  const { t, userId, rowsOf } = await setup();
  const result = await t.mutation(internal.statements.importStatement, { userId, payload: payload() });
  expect(result).toMatchObject({ ok: true, status: "imported", rowCount: 5 });
  if (!result.ok || result.status !== "imported") return;

  const statement = await t.run((ctx) => ctx.db.get(result.statementId));
  expect(statement).toMatchObject({
    statementMonth: "2026-12",
    printedTotalCents: 164235,
    rowCount: 5,
    source: { kind: "pdf", sha256: "a".repeat(64), filename: "uob-2026-12.pdf" },
  });
  const rows = await rowsOf(result.statementId);
  expect(rows.map((r) => r.amountCents).sort((a, b) => a - b)).toEqual([-148000, -3990, 1240, 14800, 300185]);
  expect(rows.find((r) => r.merchantKey === "GRAB RIDES SINGAPORE")).toMatchObject({
    postDate: "2026-12-13",
    category: "Transport",
    excluded: false,
    dismissedFlags: [],
  });
});

test("re-import of the same file writes nothing and returns the existing id", async () => {
  const { t, userId, counts, importOk } = await setup();
  const statementId = await importOk();
  const before = await counts();
  const again = await t.mutation(internal.statements.importStatement, { userId, payload: payload() });
  expect(again).toEqual({ ok: true, status: "already_imported", statementId });
  expect(await counts()).toEqual(before);
  expect(before).toEqual({ statements: 1, rows: 5 });
});

test("same card and month from a different file is statement_exists", async () => {
  const { t, userId, counts, importOk } = await setup();
  const statementId = await importOk();
  const other = payload({ source: { kind: "pdf", sha256: "b".repeat(64) } });
  expect(await t.mutation(internal.statements.importStatement, { userId, payload: other })).toMatchObject({
    ok: false,
    error: "statement_exists",
    statementId,
  });
  expect(await counts()).toEqual({ statements: 1, rows: 5 });
});

test("failed checks, bad payloads and dry runs write nothing", async () => {
  const { t, userId, counts } = await setup();
  const mismatch = payload();
  mismatch.rows.splice(2, 1);
  expect(await t.mutation(internal.statements.importStatement, { userId, payload: mismatch })).toEqual({
    ok: false,
    error: "total_mismatch",
    expected: 164235,
    parsed: 162995,
    diff: 1240,
  });
  expect(
    await t.mutation(internal.statements.importStatement, { userId, payload: payload({ periodEnd: "2026-12-32" }) }),
  ).toMatchObject({ ok: false, error: "invalid_payload", issues: ["periodEnd: not a date"] });
  expect(
    await t.mutation(internal.statements.importStatement, { userId, payload: payload(), dryRun: true }),
  ).toEqual({ ok: true, status: "dry_run_ok", rowCount: 5 });
  expect(await counts()).toEqual({ statements: 0, rows: 0 });
});

test("unknown card lists the known cards", async () => {
  const { t, userId, counts } = await setup();
  expect(
    await t.mutation(internal.statements.importStatement, {
      userId,
      payload: payload({ card: { issuer: "UOB", last4: "9999" } }),
    }),
  ).toEqual({
    ok: false,
    error: "unknown_card",
    knownCards: [{ issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" }],
  });
  expect(await counts()).toEqual({ statements: 0, rows: 0 });
});

test("replace with the same file swaps the rows and keeps the id", async () => {
  const { t, userId, counts, rowsOf, importOk } = await setup();
  const statementId = await importOk();
  // The agent applies merchant rules; the server stores what it sent.
  await t.run((ctx) =>
    ctx.db.insert("merchantRules", { userId, merchantKey: "SHOPEE SINGAPORE MP", category: "Groceries" }),
  );

  // Corrected: the refund was really 49.90, and a missed 20.00 purchase added.
  const corrected = payload({ printedTotal: "1,652.35" });
  corrected.rows[4].amount = "-49.90";
  corrected.rows.push({ txnDate: "2026-12-14", description: "TOAST BOX · RAFFLES PLACE", amount: "20.00", kind: "purchase", category: "Dining" });

  const replaced = await t.mutation(internal.statements.replaceStatement, { userId, payload: corrected });
  expect(replaced).toEqual({ ok: true, status: "replaced", statementId, rowsRemoved: 5, rowsAdded: 6 });

  const statement = await t.run((ctx) => ctx.db.get(statementId));
  expect(statement?.printedTotalCents).toBe(165235);
  expect(statement?.rowCount).toBe(6);
  expect(statement?.replacedAt).toEqual(expect.any(Number));
  const rows = await rowsOf(statementId);
  expect(rows.reduce((sum, r) => sum + r.amountCents, 0)).toBe(165235);
  expect(rows.find((r) => r.merchantKey === "SHOPEE SINGAPORE MP")?.category).toBe("Shopping");
  expect(await counts()).toEqual({ statements: 1, rows: 6 });

  // By statement id too, and the same file again still goes through.
  expect(
    await t.mutation(internal.statements.replaceStatement, { userId, statementId, payload: corrected }),
  ).toMatchObject({ status: "replaced", rowsRemoved: 6, rowsAdded: 6 });
});

test("a failed replace leaves the old rows", async () => {
  const { t, userId, rowsOf, importOk } = await setup();
  const statementId = await importOk();
  const rowsBefore = await rowsOf(statementId);
  const statementBefore = await t.run((ctx) => ctx.db.get(statementId));

  const bad = payload({ printedTotal: "1,000.00" });
  bad.rows.pop();
  expect(await t.mutation(internal.statements.replaceStatement, { userId, payload: bad })).toMatchObject({
    ok: false,
    error: "total_mismatch",
  });
  expect(await rowsOf(statementId)).toEqual(rowsBefore);
  expect(await t.run((ctx) => ctx.db.get(statementId))).toEqual(statementBefore);
});

test("replace of a statement that doesn't exist is statement_not_found", async () => {
  const { t, userId, counts, importOk } = await setup();
  const statementId = await importOk();
  expect(
    await t.mutation(internal.statements.replaceStatement, {
      userId,
      payload: payload({ statementMonth: "2026-11", periodStart: "2026-10-16", periodEnd: "2026-11-15" }),
    }),
  ).toEqual({ ok: false, error: "statement_not_found" });
  // An id that isn't the payload's card and month.
  const november = await t.run(async (ctx) => {
    const dec = (await ctx.db.get(statementId))!;
    return ctx.db.insert("statements", {
      userId,
      cardId: dec.cardId,
      statementMonth: "2026-11",
      periodStart: "2026-10-16",
      periodEnd: "2026-11-15",
      printedTotalCents: 0,
      source: { kind: "pdf", sha256: "c".repeat(64) },
      rowCount: 0,
      importedAt: 0,
    });
  });
  expect(
    await t.mutation(internal.statements.replaceStatement, { userId, statementId: november, payload: payload() }),
  ).toEqual({ ok: false, error: "statement_not_found" });
  expect(await counts()).toEqual({ statements: 2, rows: 5 });
});

test("API keys without a scope read as write", async () => {
  const { t, userId } = await setup();
  const keys = await t.run(async (ctx) => {
    const base = { userId, name: "k", hashedKey: "h", prefix: "yaft_abc", createdAt: 0 };
    const old = await ctx.db.insert("apiKeys", base);
    const read = await ctx.db.insert("apiKeys", { ...base, hashedKey: "h2", scope: "read" });
    return [await ctx.db.get(old), await ctx.db.get(read)];
  });
  expect(keys.map((key) => apiKeyScope(key!))).toEqual(["write", "read"]);
});
