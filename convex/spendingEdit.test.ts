/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
type TestConvex = ReturnType<typeof convexTest>;
type ComponentRunner = TestConvex & {
  runInComponent: (
    name: string,
    handler: (ctx: {
      db: { insert: (table: "sessions", doc: { userId: string; component: string }) => Promise<string> };
    }) => Promise<string>,
  ) => Promise<string>;
};

type RowInput = Partial<Doc<"spendingTransactions">> & { txnDate: string; description: string; amountCents: number };

/** Made-up fixture: one card, three categories, one merchant in four states. */
async function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    const otherUserId = await ctx.db.insert("users", { name: "Other User" });
    const card = await ctx.db.insert("fundingSources", { userId, name: "Card A", kind: "credit_card", issuer: "Bank", last4: "1111", order: 0 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const shopping = await ctx.db.insert("categories", { userId, name: "Shopping", kind: "spend", order: 1 });
    const oldCat = await ctx.db.insert("categories", { userId, name: "Old", kind: "spend", order: 2, archivedAt: 1 });
    const statement = await ctx.db.insert("statements", { userId, sourceId: card, statementMonth: "2026-11", periodEnd: "2026-11-20", origin: "mcp", debitsCents: 0, creditsCents: 0, rowCount: 3, importedAt: 1 });
    const add = (row: RowInput) =>
      ctx.db.insert("spendingTransactions", {
        userId,
        sourceId: card,
        month: row.txnDate.slice(0, 7),
        merchantKey: row.description,
        type: "purchase",
        method: "card",
        categorySource: "none",
        excluded: false,
        flags: [],
        needsReview: false,
        dedupeKey: `${row.txnDate}|${row.description}|${row.amountCents}`,
        createdAt: 0,
        ...row,
      });
    const target = await add({ txnDate: "2026-11-03", description: "SAMPLE CAFE", amountCents: 500, flags: ["uncategorised", "new_merchant"], needsReview: true, statementId: statement });
    const agentRow = await add({ txnDate: "2026-11-04", description: "SAMPLE CAFE", amountCents: 650, categoryId: shopping, categorySource: "agent", needsReview: true, statementId: statement });
    const openRow = await add({ txnDate: "2026-11-05", description: "SAMPLE CAFE", amountCents: 700, flags: ["uncategorised"], needsReview: true });
    const userRow = await add({ txnDate: "2026-11-06", description: "SAMPLE CAFE", amountCents: 900, categoryId: shopping, categorySource: "user" });
    const backfillRow = await add({ txnDate: "2026-10-06", description: "SAMPLE CAFE", amountCents: 800, categoryId: shopping, categorySource: "backfill" });
    const otherMerchant = await add({ txnDate: "2026-11-07", description: "SAMPLE BOOKS", amountCents: 2000, flags: ["uncategorised"], needsReview: true });
    const refund = await add({ txnDate: "2026-11-08", description: "SAMPLE BOOKS", amountCents: -300, type: "refund", categoryId: shopping, categorySource: "user" });
    const otherCard = await ctx.db.insert("fundingSources", { userId: otherUserId, name: "Theirs", kind: "cash", issuer: "Cash", order: 0 });
    const theirs = await ctx.db.insert("spendingTransactions", {
      userId: otherUserId, sourceId: otherCard, txnDate: "2026-11-04", month: "2026-11", description: "SAMPLE CAFE",
      merchantKey: "SAMPLE CAFE", amountCents: 999, type: "purchase", method: "cash", categorySource: "none",
      excluded: false, flags: ["uncategorised"], needsReview: true, dedupeKey: "x", createdAt: 0,
    });
    return { userId, card, food, shopping, oldCat, statement, target, agentRow, openRow, userRow, backfillRow, otherMerchant, refund, theirs };
  });
  const sessionId = await (t as ComponentRunner).runInComponent("auth", (ctx) =>
    ctx.db.insert("sessions", { userId: ids.userId, component: "auth" }),
  );
  return { t, as: t.withIdentity({ subject: sessionId }), ...ids };
}

describe("setCategory", () => {
  test("sets one row and clears only the uncategorised flag", async () => {
    const { t, as, target, food, openRow } = await setup();
    const result = await as.mutation(api.spending.transactions.setCategory, { id: target, categoryId: food, rememberForMerchant: false });
    expect(result.otherRowsChanged).toBe(0);
    const [row, open, rules] = await t.run(async (ctx) => [
      await ctx.db.get(target),
      await ctx.db.get(openRow),
      await ctx.db.query("merchantRules").collect(),
    ] as const);
    expect(row).toMatchObject({ categoryId: food, categorySource: "user", flags: ["new_merchant"], needsReview: true });
    expect(open?.categoryId).toBeUndefined();
    expect(rules).toHaveLength(0);
  });

  test("Use for all saves a rule and fixes the merchant's open rows only", async () => {
    const { t, as, target, food, shopping, agentRow, openRow, userRow, backfillRow, theirs } = await setup();
    const result = await as.mutation(api.spending.transactions.setCategory, { id: target, categoryId: food, rememberForMerchant: true });
    expect(result.otherRowsChanged).toBe(2);
    const rows = await t.run(async (ctx) => ({
      agent: await ctx.db.get(agentRow),
      open: await ctx.db.get(openRow),
      user: await ctx.db.get(userRow),
      backfill: await ctx.db.get(backfillRow),
      theirs: await ctx.db.get(theirs),
      rules: await ctx.db.query("merchantRules").collect(),
    }));
    expect(rows.agent).toMatchObject({ categoryId: food, categorySource: "rule", needsReview: false });
    expect(rows.open).toMatchObject({ categoryId: food, categorySource: "rule", flags: [], needsReview: false });
    expect(rows.user).toMatchObject({ categoryId: shopping, categorySource: "user" });
    expect(rows.backfill).toMatchObject({ categoryId: shopping, categorySource: "backfill" });
    expect(rows.theirs?.categoryId).toBeUndefined();
    expect(rows.rules).toHaveLength(1);
    expect(rows.rules[0]).toMatchObject({ pattern: "SAMPLE CAFE", match: "exact", categoryId: food, origin: "review", status: "active", priority: 10 });
  });

  test("a second Use for all updates the same rule", async () => {
    const { t, as, target, openRow, food, shopping } = await setup();
    await as.mutation(api.spending.transactions.setCategory, { id: target, categoryId: food, rememberForMerchant: true });
    await as.mutation(api.spending.transactions.setCategory, { id: target, categoryId: shopping, rememberForMerchant: true });
    const [rules, open] = await t.run(async (ctx) => [await ctx.db.query("merchantRules").collect(), await ctx.db.get(openRow)] as const);
    expect(rules).toHaveLength(1);
    expect(rules[0].categoryId).toBe(shopping);
    expect(open?.categoryId).toBe(shopping);
  });

  test("refuses archived categories and other users' rows", async () => {
    const { as, target, oldCat, food, theirs } = await setup();
    await expect(as.mutation(api.spending.transactions.setCategory, { id: target, categoryId: oldCat, rememberForMerchant: false })).rejects.toThrow(/archived/);
    await expect(as.mutation(api.spending.transactions.setCategory, { id: theirs, categoryId: food, rememberForMerchant: false })).rejects.toThrow(/Not found/);
  });
});

describe("bulk actions", () => {
  test("bulkSetCategory sets every row and learns each merchant", async () => {
    const { t, as, target, otherMerchant, food } = await setup();
    const result = await as.mutation(api.spending.transactions.bulkSetCategory, { ids: [target, otherMerchant], categoryId: food, rememberForMerchant: true });
    expect(result).toEqual({ updated: 2, otherRowsChanged: 2 });
    const rules = await t.run((ctx) => ctx.db.query("merchantRules").collect());
    expect(rules.map((r) => r.pattern).sort()).toEqual(["SAMPLE BOOKS", "SAMPLE CAFE"]);
  });

  test("takes at most 100 rows", async () => {
    const { as, target, food } = await setup();
    const ids = Array.from({ length: 101 }, () => target);
    await expect(as.mutation(api.spending.transactions.bulkMarkReviewed, { ids })).rejects.toThrow(/100/);
    await expect(as.mutation(api.spending.transactions.bulkSetCategory, { ids, categoryId: food, rememberForMerchant: false })).rejects.toThrow(/100/);
  });
});

describe("review", () => {
  test("markReviewed clears flags but a row with no category stays flagged", async () => {
    const { t, as, target, agentRow } = await setup();
    await as.mutation(api.spending.transactions.bulkMarkReviewed, { ids: [target, agentRow] });
    const [row, agent] = await t.run(async (ctx) => [await ctx.db.get(target), await ctx.db.get(agentRow)] as const);
    expect(row).toMatchObject({ flags: ["uncategorised"], needsReview: true });
    expect(agent).toMatchObject({ flags: [], categorySource: "user", needsReview: false });
    expect(agent?.reviewedAt).toBeTypeOf("number");
  });

  test("acceptCategory keeps the agent's category", async () => {
    const { t, as, agentRow, shopping, target } = await setup();
    await as.mutation(api.spending.transactions.acceptCategory, { id: agentRow });
    expect(await t.run((ctx) => ctx.db.get(agentRow))).toMatchObject({ categoryId: shopping, categorySource: "user", needsReview: false });
    await expect(as.mutation(api.spending.transactions.acceptCategory, { id: target })).rejects.toThrow(/no category/);
  });
});

describe("other edits", () => {
  test("setExcluded with Always exclude needs a category, then sets the rule", async () => {
    const { t, as, target, userRow, agentRow } = await setup();
    await expect(as.mutation(api.spending.transactions.setExcluded, { id: target, excluded: true, alwaysForMerchant: true })).rejects.toThrow(/category first/);
    const result = await as.mutation(api.spending.transactions.setExcluded, { id: userRow, excluded: true, alwaysForMerchant: true });
    expect(result.otherRowsChanged).toBe(4);
    const [rules, agent] = await t.run(async (ctx) => [await ctx.db.query("merchantRules").collect(), await ctx.db.get(agentRow)] as const);
    expect(rules[0]).toMatchObject({ pattern: "SAMPLE CAFE", setExcluded: true });
    expect(agent?.excluded).toBe(true);
  });

  test("setNotes trims, clears and limits", async () => {
    const { t, as, target } = await setup();
    await as.mutation(api.spending.transactions.setNotes, { id: target, notes: "  split with a friend " });
    expect((await t.run((ctx) => ctx.db.get(target)))?.notes).toBe("split with a friend");
    await as.mutation(api.spending.transactions.setNotes, { id: target, notes: "   " });
    expect((await t.run((ctx) => ctx.db.get(target)))?.notes).toBeUndefined();
    await expect(as.mutation(api.spending.transactions.setNotes, { id: target, notes: "x".repeat(501) })).rejects.toThrow(/500/);
  });

  test("remove deletes the row and lowers the statement's row count", async () => {
    const { t, as, target, statement, theirs } = await setup();
    await as.mutation(api.spending.transactions.remove, { id: target });
    const [row, st] = await t.run(async (ctx) => [await ctx.db.get(target), await ctx.db.get(statement)] as const);
    expect(row).toBeNull();
    expect(st?.rowCount).toBe(2);
    await expect(as.mutation(api.spending.transactions.remove, { id: theirs })).rejects.toThrow(/Not found/);
  });

  test("edits need a signed-in user", async () => {
    const { t, target } = await setup();
    await expect(t.mutation(api.spending.transactions.markReviewed, { id: target })).rejects.toThrow(/Not signed in/);
  });
});

describe("filteredSummary and exportRows", () => {
  test("total the whole filtered set", async () => {
    const { as, card } = await setup();
    const nov = await as.query(api.spending.transactions.filteredSummary, { month: "2026-11" });
    expect(nov).toEqual({ rowCount: 6, spendCents: 500 + 650 + 700 + 900 + 2000 - 300, moneyInCents: 300, reviewCount: 4, capped: false });
    const flagged = await as.query(api.spending.transactions.filteredSummary, { flaggedOnly: true, sourceId: card });
    expect(flagged.rowCount).toBe(4);
  });

  test("export carries the statement month", async () => {
    const { as } = await setup();
    const { rows } = await as.query(api.spending.transactions.exportRows, { month: "2026-11" });
    const withStatement = rows.filter((row) => row.statementMonth === "2026-11");
    expect(withStatement).toHaveLength(2);
    expect(rows.find((row) => row.description === "SAMPLE BOOKS")?.statementMonth).toBeNull();
  });
});
