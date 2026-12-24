/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import type { StatementInput } from "../features/statements/lib/schema";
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
      {
        txnDate: "2026-12-07",
        description: "KAIZEN STUDIOS PTE LTD",
        amount: "148.00",
        kind: "purchase",
        category: "Shopping",
      },
      {
        txnDate: "2026-12-03",
        description: "SHOPEE SINGAPORE MP",
        amount: "3,001.85",
        kind: "purchase",
        category: "Shopping",
      },
      {
        txnDate: "2026-12-12",
        postDate: "2026-12-13",
        description: "GRAB* RIDES SINGAPORE",
        amount: "12.40",
        kind: "purchase",
        category: "Transport",
      },
      {
        txnDate: "2026-12-04",
        description: "PAYMENT - THANK YOU",
        amount: "-1,480.00",
        kind: "payment",
        category: "Other",
      },
      {
        txnDate: "2026-12-08",
        description: "UNIQLO ION · REFUND",
        amount: "-39.90",
        kind: "refund",
        category: "Shopping",
      },
    ],
    ...overrides,
  };
}

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    await ctx.db.insert("cards", {
      userId,
      issuer: "UOB",
      product: "PPV",
      last4: "4821",
      label: "UOB PPV",
      sortOrder: 0,
    });
    return userId;
  });
  const counts = () =>
    t.run(async (ctx) => ({
      statements: (await ctx.db.query("statements").collect()).length,
      rows: (await ctx.db.query("spendRows").collect()).length,
    }));
  const rowsOf = (statementId: Id<"statements">) =>
    t.run((ctx) =>
      ctx.db
        .query("spendRows")
        .withIndex("by_statementId", (q) => q.eq("statementId", statementId))
        .collect(),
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
  const other = payload({ source: { kind: "pdf", sha256: "b".repeat(64), filename: "other.pdf" } });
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
  expect(await t.mutation(internal.statements.importStatement, { userId, payload: payload(), dryRun: true })).toEqual({
    ok: true,
    status: "dry_run_ok",
    rowCount: 5,
  });
  expect(await counts()).toEqual({ statements: 0, rows: 0 });
});

test("a PDF import needs a filename; a sheet import doesn't", async () => {
  const { t, userId, counts } = await setup();
  for (const filename of [undefined, "  "]) {
    const result = await t.mutation(internal.statements.importStatement, {
      userId,
      payload: payload({ source: { kind: "pdf", sha256: "a".repeat(64), filename } }),
    });
    expect(result).toMatchObject({
      ok: false,
      error: "invalid_payload",
      issues: [expect.stringContaining("source.filename")],
    });
  }
  expect(await counts()).toEqual({ statements: 0, rows: 0 });
  expect(
    await t.mutation(internal.statements.importStatement, {
      userId,
      payload: payload({ source: { kind: "sheet", sha256: "a".repeat(64) } }),
    }),
  ).toMatchObject({ ok: true, status: "imported" });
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
  corrected.rows.push({
    txnDate: "2026-12-14",
    description: "TOAST BOX · RAFFLES PLACE",
    amount: "20.00",
    kind: "purchase",
    category: "Dining",
  });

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

test("listCards sorts by sortOrder; listCategories returns the fixed list and rules", async () => {
  const { t, userId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("cards", {
      userId,
      issuer: "Citi",
      product: "Rewards",
      last4: "3318",
      label: "Citi Rewards",
      sortOrder: -1,
    });
    await ctx.db.insert("merchantRules", { userId, merchantKey: "GRAB RIDES SINGAPORE", category: "Transport" });
  });
  expect(await t.query(internal.statements.listCards, { userId })).toEqual({
    cards: [
      { issuer: "Citi", product: "Rewards", last4: "3318", label: "Citi Rewards" },
      { issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" },
    ],
  });
  const categories = await t.query(internal.statements.listCategories, { userId });
  expect(categories.categories).toHaveLength(12);
  expect(categories.merchantRules).toEqual([{ merchantKey: "GRAB RIDES SINGAPORE", category: "Transport" }]);
});

test("listStatements marks each card-month imported or missing", async () => {
  const { t, userId, importOk } = await setup();
  const statementId = await importOk();
  expect(await t.query(internal.statements.listStatements, { userId, from: "2026-11", to: "2026-12" })).toMatchObject({
    cards: [
      {
        last4: "4821",
        months: [
          { month: "2026-11", status: "missing" },
          { month: "2026-12", status: "imported", statementId, rowCount: 5, printedTotalCents: 164235 },
        ],
      },
    ],
  });
});

test("getSpending and listSpendRows honour flags, dismissals and exclusions", async () => {
  const { t, userId, importOk, rowsOf } = await setup();
  const statementId = await importOk();
  // The three purchases are all new merchants (no earlier rows).
  expect(await t.query(internal.statements.getSpending, { userId, month: "2026-12" })).toMatchObject({
    outgoingCents: 316225,
    previousMonthCents: 0,
    byCategory: { Shopping: 314985, Transport: 1240 },
    byCard: [{ last4: "4821", outgoingCents: 316225 }],
    feesCents: 0,
    flaggedCount: 3,
  });

  const rows = await rowsOf(statementId);
  const grab = rows.find((r) => r.merchantKey === "GRAB RIDES SINGAPORE")!;
  const kaizen = rows.find((r) => r.merchantKey === "KAIZEN STUDIOS PTE LTD")!;
  await t.run(async (ctx) => {
    await ctx.db.patch(grab._id, { dismissedFlags: ["new_merchant"] });
    await ctx.db.patch(kaizen._id, { excluded: true });
  });
  expect(await t.query(internal.statements.getSpending, { userId, month: "2026-12" })).toMatchObject({
    outgoingCents: 301425,
    flaggedCount: 1,
  });

  const list = (args: Record<string, unknown>) =>
    t.query(internal.statements.listSpendRows, { userId, month: "2026-12", ...args });
  const all = await list({});
  expect(all).toMatchObject({ ok: true, total: 5, nextCursor: null });
  if (!all.ok) return;
  expect(all.rows.map((r) => r.txnDate)).toEqual([
    "2026-12-12",
    "2026-12-08",
    "2026-12-07",
    "2026-12-04",
    "2026-12-03",
  ]);
  expect(all.rows.find((r) => r.id === grab._id)?.flags).toEqual([]);
  expect(all.rows.find((r) => r.id === kaizen._id)).toMatchObject({ excluded: true, flags: ["new_merchant"] });

  const merchants = async (args: Record<string, unknown>) => {
    const page = await list(args);
    return page.ok ? page.rows.map((r) => r.merchantKey) : page;
  };
  expect(await merchants({ flaggedOnly: true })).toEqual(["SHOPEE SINGAPORE MP"]);
  expect(await merchants({ search: "grab" })).toEqual(["GRAB RIDES SINGAPORE"]);
  expect(await merchants({ category: "Shopping" })).toEqual([
    "UNIQLO ION",
    "KAIZEN STUDIOS PTE LTD",
    "SHOPEE SINGAPORE MP",
  ]);
  expect(await list({ cursor: "3" })).toMatchObject({ total: 5, nextCursor: null, rows: [{}, {}] });
  expect(await list({ card: { issuer: "UOB", last4: "9999" } })).toMatchObject({ ok: false, error: "unknown_card" });
  expect(await list({ month: "2026-11" })).toMatchObject({ total: 0, rows: [] });
});
