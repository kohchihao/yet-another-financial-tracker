/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { hashApiKey } from "./lib/apiKeys";
import schema from "./schema";
import * as spendingMcp from "./spending/mcp";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const KEY = "yaft_sample-test-key";
const OTHER_KEY = "yaft_other-test-key";

/** Made-up fixture: two users with a key each, one card, two categories, a few rows. */
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    const otherUserId = await ctx.db.insert("users", { name: "Other User" });
    const keyId = await ctx.db.insert("apiKeys", { userId, name: "test", hashedKey: await hashApiKey(KEY), prefix: KEY.slice(0, 11), createdAt: 0 });
    await ctx.db.insert("apiKeys", { userId: otherUserId, name: "other", hashedKey: await hashApiKey(OTHER_KEY), prefix: OTHER_KEY.slice(0, 11), createdAt: 0 });
    const card = await ctx.db.insert("fundingSources", { userId, name: "Card A", kind: "credit_card", issuer: "Bank", last4: "1111", order: 0, activeFromMonth: "2026-10" });
    await ctx.db.insert("fundingSources", { userId, name: "Cash", kind: "cash", issuer: "Cash", order: 1 });
    const theirCard = await ctx.db.insert("fundingSources", { userId: otherUserId, name: "Theirs", kind: "credit_card", issuer: "Bank", order: 0 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const fun = await ctx.db.insert("categories", { userId, name: "Entertainment", kind: "spend", order: 1 });
    const theirCategory = await ctx.db.insert("categories", { userId: otherUserId, name: "Theirs", kind: "spend", order: 0 });
    const statement = await ctx.db.insert("statements", { userId, sourceId: card, statementMonth: "2026-11", periodEnd: "2026-11-20", origin: "backfill", debitsCents: 0, creditsCents: 0, rowCount: 3, importedAt: 0 });
    const add = (row: Partial<Doc<"spendingTransactions">> & { txnDate: string; description: string; amountCents: number }) =>
      ctx.db.insert("spendingTransactions", {
        userId, sourceId: card, statementId: statement, month: row.txnDate.slice(0, 7), merchantKey: row.description, type: "purchase",
        method: "card", categorySource: "none", excluded: false, flags: ["uncategorised"], needsReview: true,
        dedupeKey: `${row.txnDate}|${row.description}`, createdAt: 0, ...row,
      });
    const open = await add({ txnDate: "2026-11-03", description: "SAMPLE CAFE", amountCents: 500 });
    const byHand = await add({ txnDate: "2026-11-04", description: "SAMPLE BOOKS", amountCents: 2000, categoryId: fun, categorySource: "user", flags: [], needsReview: false });
    await add({ txnDate: "2026-11-05", description: "PAYMENT - THANK YOU", amountCents: -2500, type: "bill_payment", excluded: true, flags: [], needsReview: false });
    const theirs = await ctx.db.insert("spendingTransactions", {
      userId: otherUserId, sourceId: theirCard, txnDate: "2026-11-03", month: "2026-11", description: "X", merchantKey: "X", amountCents: 1,
      type: "purchase", method: "card", categorySource: "none", excluded: false, flags: [], needsReview: false, dedupeKey: "x", createdAt: 0,
    });
    await ctx.db.insert("merchantRules", { userId, match: "exact", pattern: "SAMPLE CAFE", categoryId: food, priority: 0, origin: "seed", status: "active", hits: 0, createdAt: 0 });
    return { userId, keyId, card, theirCard, food, fun, theirCategory, open, byHand, theirs };
  });
  return { t, ...ids };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ConvexError);
  const data = (error as ConvexError<{ code: string } | string>).data;
  expect(typeof data === "string" ? data : data.code).toBe(code);
}

const decRows = [
  { txnDate: "2026-12-02", description: "SAMPLE CAFE", amount: "6.80" },
  { txnDate: "2026-12-03", description: "SAMPLE CINEMA", amount: "14.00", suggestedCategory: "Entertainment" },
];
const decInput = (sourceId: string) => ({
  sourceId,
  statementMonth: "2026-12",
  periodEnd: "2026-12-20",
  file: { driveFileId: "drive-dec", fileMd5: "md5-dec", fileName: "card-a-dec.pdf" },
  totals: { debits: "20.80", credits: "0.00" },
  rows: decRows,
  agentLabel: "Test agent",
});

describe("MCP spending: auth and surface", () => {
  test("a bad or revoked key is refused", async () => {
    const { t, keyId } = await setup();
    await expectCode(t.query(api.spending.mcp.listSourcesForKey, { apiKey: "yaft_nope" }), "Invalid API key");
    await t.run((ctx) => ctx.db.patch(keyId, { revokedAt: 1 }));
    await expectCode(t.query(api.spending.mcp.listSourcesForKey, { apiKey: KEY }), "Invalid API key");
  });

  test("no delete, rule change or category create is exposed", () => {
    const names = Object.keys(spendingMcp);
    expect(names.sort()).toEqual(
      [
        "addExpense", "getFileStatus", "getSpendingSummary", "importStatement", "listCategoriesForKey", "listMissingStatements",
        "listRules", "listSourcesForKey", "listSpending", "recordFileStatus", "suggestRule", "updateTransaction",
      ].sort(),
    );
  });

  test("lists only the key owner's sources and categories", async () => {
    const { t } = await setup();
    const sources = await t.query(api.spending.mcp.listSourcesForKey, { apiKey: KEY });
    expect(sources.map((s) => `${s.name} ${s.last4}`)).toEqual(["Card A 1111", "Cash null"]);
    const categories = await t.query(api.spending.mcp.listCategoriesForKey, { apiKey: KEY });
    expect(categories.map((c) => c.name)).toEqual(["Food", "Entertainment"]);
  });
});

describe("MCP spending: import flow", () => {
  test("imports with the key's id and label, then reports the file as imported", async () => {
    const { t, card, keyId } = await setup();
    const before = await t.query(api.spending.mcp.getFileStatus, { apiKey: KEY, driveFileIds: ["drive-dec"] });
    expect(before[0]).toMatchObject({ status: "new", attempts: 0 });

    const preview = await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input: { ...decInput(card), dryRun: true } });
    expect(preview.status).toBe("preview");
    const result = await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input: decInput(card) });
    expect(result).toMatchObject({ status: "imported", categoriesApplied: { rule: 1, agent: 1, none: 0 } });

    const statement = await t.run((ctx) => ctx.db.get(result.statementId!));
    expect(statement).toMatchObject({ origin: "mcp", apiKeyId: keyId, agentLabel: "Test agent" });

    const after = await t.query(api.spending.mcp.getFileStatus, {
      apiKey: KEY,
      driveFileIds: ["drive-dec", "copy-of-dec", "other"],
      fileMd5s: ["md5-dec", "md5-dec", "md5-other"],
    });
    expect(after.map((f) => [f.status, f.matchedBy])).toEqual([
      ["imported", "driveFileId"],
      ["imported", "fileMd5"],
      ["new", null],
    ]);
  });

  test("another user's key cannot import into this card", async () => {
    const { t, card } = await setup();
    await expectCode(t.mutation(api.spending.mcp.importStatement, { apiKey: OTHER_KEY, input: decInput(card) }), "unknown_source");
  });

  test("record_file_status records skips and failures, never over an import", async () => {
    const { t, card } = await setup();
    const skip = { apiKey: KEY, driveFileId: "drive-x", fileName: "x.pdf", status: "skipped" as const, reason: "no matching source" };
    expect(await t.mutation(api.spending.mcp.recordFileStatus, skip)).toMatchObject({ ok: true });
    expect(await t.mutation(api.spending.mcp.recordFileStatus, { ...skip, status: "failed", reason: "locked" })).toMatchObject({ ok: true });
    const [file] = await t.query(api.spending.mcp.getFileStatus, { apiKey: KEY, driveFileIds: ["drive-x"] });
    expect(file).toMatchObject({ status: "failed", reason: "locked", attempts: 2 });

    await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input: decInput(card) });
    const refused = await t.mutation(api.spending.mcp.recordFileStatus, { ...skip, driveFileId: "drive-dec" });
    expect(refused).toMatchObject({ ok: false, status: "imported" });
  });

  test("list_missing_statements names card months without a statement", async () => {
    const { t } = await setup();
    const result = await t.query(api.spending.mcp.listMissingStatements, { apiKey: KEY, fromMonth: "2026-09", toMonth: "2026-12" });
    // Card A starts in 2026-10 and has 2026-11; cash has no statements.
    expect(result.missing.map((m) => `${m.source} ${m.statementMonth}`)).toEqual(["Card A •• 1111 2026-10", "Card A •• 1111 2026-12"]);
  });
});

describe("MCP spending: reads", () => {
  test("list_spending pages and checks filter ownership", async () => {
    const { t, theirCard } = await setup();
    const first = await t.query(api.spending.mcp.listSpending, { apiKey: KEY, month: "2026-11", limit: 2 });
    expect(first.rows.map((r) => r.description)).toEqual(["PAYMENT - THANK YOU", "SAMPLE BOOKS"]);
    expect(first.rows[1]).toMatchObject({ amount: "S$20.00", category: "Entertainment", source: "Card A •• 1111" });
    expect(first.rows[0]).not.toHaveProperty("userId");
    const second = await t.query(api.spending.mcp.listSpending, { apiKey: KEY, month: "2026-11", limit: 2, cursor: first.nextCursor });
    expect(second.rows.map((r) => r.description)).toEqual(["SAMPLE CAFE"]);
    expect(second.nextCursor).toBeNull();

    const flagged = await t.query(api.spending.mcp.listSpending, { apiKey: KEY, flaggedOnly: true });
    expect(flagged.rows.map((r) => r.description)).toEqual(["SAMPLE CAFE"]);
    await expectCode(t.query(api.spending.mcp.listSpending, { apiKey: KEY, sourceId: theirCard }), "unknown_source");
  });

  test("get_spending_summary leaves out bill payments", async () => {
    const { t } = await setup();
    const summary = await t.query(api.spending.mcp.getSpendingSummary, { apiKey: KEY, month: "2026-11" });
    expect(summary).toMatchObject({ spendCents: 2500, spend: "S$25.00", rowCount: 3, reviewCount: 1 });
    expect(summary.byCategory.map((c) => [c.category, c.cents])).toEqual([["Entertainment", 2000], ["Uncategorised", 500]]);
    expect(summary.bySource).toEqual([expect.objectContaining({ source: "Card A •• 1111", cents: 2500, count: 2 })]);
  });

  test("list_rules finds the active rule for a description", async () => {
    const { t } = await setup();
    const found = await t.query(api.spending.mcp.listRules, { apiKey: KEY, merchantKey: "Sample Cafe Singapore" });
    expect(found).toMatchObject({ merchantKey: "SAMPLE CAFE", rule: { pattern: "SAMPLE CAFE", category: "Food" } });
    const none = await t.query(api.spending.mcp.listRules, { apiKey: KEY, merchantKey: "UNKNOWN SHOP" });
    expect(none.rule).toBeNull();
  });
});

describe("MCP spending: agent writes", () => {
  test("an agent's category goes to review", async () => {
    const { t, open, food } = await setup();
    const row = await t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: open, categoryId: food, notes: " lunch " });
    expect(row).toMatchObject({ category: "Food", categorySource: "agent", needsReview: true, flags: [], notes: "lunch" });
  });

  test("an agent cannot recategorise a row Marcus set by hand", async () => {
    const { t, byHand, food } = await setup();
    await expectCode(t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: byHand, categoryId: food }), "user_category");
    const notes = await t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: byHand, notes: "gift" });
    expect(notes).toMatchObject({ categorySource: "user", needsReview: false, notes: "gift" });
  });

  test("excluding a row sends it to review", async () => {
    const { t, byHand } = await setup();
    const row = await t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: byHand, excluded: true });
    expect(row).toMatchObject({ excluded: true, needsReview: true });
  });

  test("another user's row or category is refused", async () => {
    const { t, theirs, open, theirCategory } = await setup();
    await expectCode(t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: theirs, notes: "x" }), "not_found");
    await expectCode(t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: open, categoryId: theirCategory }), "unknown_category");
    await expectCode(t.mutation(api.spending.mcp.updateTransaction, { apiKey: KEY, id: "garbage", notes: "x" }), "not_found");
  });

  test("a suggested rule is saved once and does nothing at import", async () => {
    const { t, card, fun, keyId } = await setup();
    const args = { apiKey: KEY, pattern: "sample cinema", match: "exact" as const, categoryId: fun, reason: "Cinema tickets", agentLabel: "Test agent" };
    const first = await t.mutation(api.spending.mcp.suggestRule, args);
    expect(first).toMatchObject({ status: "suggested", created: true });
    expect(await t.mutation(api.spending.mcp.suggestRule, args)).toMatchObject({ id: first.id, created: false });
    const stored = await t.run((ctx) => ctx.db.get(first.id));
    expect(stored).toMatchObject({ pattern: "SAMPLE CINEMA", status: "suggested", origin: "agent", apiKeyId: keyId, reason: "Cinema tickets", suggestedBy: "Test agent" });

    const input = { ...decInput(card), rows: [{ txnDate: "2026-12-03", description: "SAMPLE CINEMA", amount: "14.00" }], totals: { debits: "14.00", credits: "0.00" } };
    const result = await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input });
    expect(result.categoriesApplied).toEqual({ rule: 0, agent: 0, none: 1 });

    const rules = await t.query(api.spending.mcp.listRules, { apiKey: KEY });
    expect(rules.rules.map((r) => `${r.pattern}:${r.status}`)).toEqual(["SAMPLE CAFE:active", "SAMPLE CINEMA:suggested"]);
  });
});
