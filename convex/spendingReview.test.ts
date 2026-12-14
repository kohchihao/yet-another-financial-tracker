/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
type ComponentRunner = ReturnType<typeof convexTest> & {
  runInComponent: (
    name: string,
    handler: (ctx: { db: { insert: (table: "sessions", doc: { userId: string; component: string }) => Promise<string> } }) => Promise<string>,
  ) => Promise<string>;
};

/** Made-up fixture: one card, two statements (Nov from an agent, Oct backfill), a manual row and a suggested rule. */
async function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    const otherUserId = await ctx.db.insert("users", { name: "Other User" });
    const card = await ctx.db.insert("fundingSources", { userId, name: "Card A", kind: "credit_card", issuer: "Bank", last4: "1111", order: 0 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const fun = await ctx.db.insert("categories", { userId, name: "Fun", kind: "spend", order: 1 });
    const nov = await ctx.db.insert("statements", { userId, sourceId: card, statementMonth: "2026-11", periodEnd: "2026-11-20", origin: "mcp", driveFileId: "drive-nov", debitsCents: 0, creditsCents: 0, rowCount: 3, importedAt: 2 });
    const oct = await ctx.db.insert("statements", { userId, sourceId: card, statementMonth: "2026-10", periodEnd: "2026-10-20", origin: "backfill", debitsCents: 0, creditsCents: 0, rowCount: 1, importedAt: 1 });
    await ctx.db.insert("driveFiles", { userId, driveFileId: "drive-nov", fileName: "nov.pdf", status: "imported", statementId: nov, attempts: 1, updatedAt: 0 });
    const add = (row: Partial<Doc<"spendingTransactions">> & { txnDate: string; description: string; amountCents: number }) =>
      ctx.db.insert("spendingTransactions", {
        userId, sourceId: card, month: row.txnDate.slice(0, 7), merchantKey: row.description, type: "purchase", method: "card",
        categorySource: "none", excluded: false, flags: ["uncategorised"], needsReview: true, dedupeKey: `${row.txnDate}|${row.description}|${row.amountCents}`,
        createdAt: 0, ...row,
      });
    const cafe = await add({ txnDate: "2026-11-03", description: "SAMPLE CAFE", amountCents: 500, statementId: nov });
    const cafeAgent = await add({ txnDate: "2026-11-05", description: "SAMPLE CAFE", amountCents: 650, statementId: nov, categoryId: fun, categorySource: "agent", flags: [] });
    const dupInStatement = await add({ txnDate: "2026-11-06", description: "SAMPLE BOOKS", amountCents: 2000, statementId: nov, categoryId: fun, categorySource: "rule", flags: ["possible_duplicate"] });
    const manualTwin = await add({ txnDate: "2026-11-06", description: "SAMPLE BOOKS", amountCents: 2000, categoryId: fun, categorySource: "user", flags: ["possible_duplicate"] });
    const octRow = await add({ txnDate: "2026-10-03", description: "SAMPLE CAFE", amountCents: 450, statementId: oct, categoryId: fun, categorySource: "backfill", flags: [], needsReview: false });
    const suggested = await ctx.db.insert("merchantRules", { userId, match: "exact", pattern: "SAMPLE CAFE", categoryId: food, priority: 0, origin: "agent", status: "suggested", reason: "Coffee", hits: 0, createdAt: 0 });
    const theirs = await ctx.db.insert("statements", { userId: otherUserId, sourceId: card, statementMonth: "2026-11", periodEnd: "2026-11-20", origin: "mcp", debitsCents: 0, creditsCents: 0, rowCount: 0, importedAt: 0 });
    return { userId, card, food, fun, nov, oct, cafe, cafeAgent, dupInStatement, manualTwin, octRow, suggested, theirs };
  });
  const sessionId = await (t as ComponentRunner).runInComponent("auth", (ctx) => ctx.db.insert("sessions", { userId: ids.userId, component: "auth" }));
  return { t, as: t.withIdentity({ subject: sessionId }), ...ids };
}

describe("review list", () => {
  test("groups review rows by statement, newest first, manual rows after", async () => {
    const { as, nov } = await setup();
    const { groups, total, capped } = await as.query(api.spending.review.list, {});
    expect(total).toBe(4);
    expect(capped).toBe(false);
    expect(groups.map((g) => [g.statementId, g.statementMonth, g.rows.length])).toEqual([
      [nov, "2026-11", 3],
      [null, null, 1],
    ]);
    expect(groups[0].rows.map((r) => r.txnDate)).toEqual(["2026-11-06", "2026-11-05", "2026-11-03"]);
  });

  test("one statement only, and counts per statement", async () => {
    const { as, nov, oct, theirs } = await setup();
    const one = await as.query(api.spending.review.list, { statementId: nov });
    expect(one.groups).toHaveLength(1);
    expect(await as.query(api.spending.review.list, { statementId: oct })).toMatchObject({ total: 0 });
    await expect(as.query(api.spending.review.list, { statementId: theirs })).rejects.toThrow("Not found");
    expect(await as.query(api.spending.review.countsByStatement, {})).toEqual({ [nov]: 3 });
  });
});

describe("statements.remove", () => {
  test("deletes the statement and its rows, and frees the Drive file for re-import", async () => {
    const { t, as, nov, octRow, manualTwin } = await setup();
    expect(await as.mutation(api.spending.statements.remove, { id: nov })).toEqual({ rowsDeleted: 3 });
    const after = await t.run(async (ctx) => ({
      statement: await ctx.db.get(nov),
      rows: await ctx.db.query("spendingTransactions").collect(),
      file: await ctx.db.query("driveFiles").unique(),
      twin: await ctx.db.get(manualTwin),
    }));
    expect(after.statement).toBeNull();
    expect(after.rows.map((r) => r._id).sort()).toEqual([octRow, manualTwin].sort());
    expect(after.file).toMatchObject({ status: "failed", reason: "deleted by user" });
    expect(after.file).not.toHaveProperty("statementId");
    // The manual twin is no longer a duplicate; its category was set by hand, so it leaves review.
    expect(after.twin).toMatchObject({ flags: [], needsReview: false });
  });

  test("another user's statement is not found", async () => {
    const { as, theirs } = await setup();
    await expect(as.mutation(api.spending.statements.remove, { id: theirs })).rejects.toThrow("Not found");
  });

  test("deleting one row of a duplicate pair clears the other's flag", async () => {
    const { t, as, dupInStatement, manualTwin } = await setup();
    await as.mutation(api.spending.transactions.remove, { id: dupInStatement });
    expect(await t.run((ctx) => ctx.db.get(manualTwin))).toMatchObject({ flags: [], needsReview: false });
  });
});

describe("rules", () => {
  test("approve activates the suggestion and fixes open rows only", async () => {
    const { t, as, suggested, cafe, cafeAgent, octRow, food, fun } = await setup();
    expect(await as.query(api.spending.rules.preview, { match: "exact", pattern: "sample cafe" })).toMatchObject({ matched: 3, open: 2 });
    expect(await as.mutation(api.spending.rules.approve, { id: suggested })).toEqual({ applied: 2 });
    const [rule, a, b, c] = await t.run(async (ctx) => [
      await ctx.db.get(suggested), await ctx.db.get(cafe), await ctx.db.get(cafeAgent), await ctx.db.get(octRow),
    ] as const);
    expect(rule).toMatchObject({ status: "active", priority: 10, hits: 2 });
    expect(a).toMatchObject({ categoryId: food, categorySource: "rule", flags: [], needsReview: false });
    expect(b).toMatchObject({ categoryId: food, categorySource: "rule", needsReview: false });
    expect(c).toMatchObject({ categoryId: fun, categorySource: "backfill" });
    await expect(as.mutation(api.spending.rules.approve, { id: suggested })).rejects.toThrow("already active");
  });

  test("reject deletes a suggestion, and cannot delete an active rule", async () => {
    const { t, as, suggested } = await setup();
    await as.mutation(api.spending.rules.reject, { id: suggested });
    expect(await t.run((ctx) => ctx.db.get(suggested))).toBeNull();
    const active = await t.run(async (ctx) => {
      const userId = (await ctx.db.query("users").first())!._id;
      const food = (await ctx.db.query("categories").first())!._id;
      return ctx.db.insert("merchantRules", { userId, match: "prefix", pattern: "GRAB", categoryId: food, priority: 0, origin: "seed", status: "active", hits: 0, createdAt: 0 });
    });
    await expect(as.mutation(api.spending.rules.reject, { id: active })).rejects.toThrow("Only suggested");
  });

  test("lists suggestions apart, edits and deletes rules", async () => {
    const { t, as, suggested } = await setup();
    const listed = await as.query(api.spending.rules.list, {});
    expect(listed.suggested.map((r) => r._id)).toEqual([suggested]);
    expect(listed.active).toEqual([]);
    await as.mutation(api.spending.rules.update, { id: suggested, pattern: " sample  cafe ", match: "prefix" });
    expect(await t.run((ctx) => ctx.db.get(suggested))).toMatchObject({ pattern: "SAMPLE CAFE", match: "prefix" });
    await as.mutation(api.spending.rules.remove, { id: suggested });
    expect(await t.run((ctx) => ctx.db.get(suggested))).toBeNull();
  });
});
