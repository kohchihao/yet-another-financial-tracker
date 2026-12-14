/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { hashApiKey } from "./lib/apiKeys";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const KEY = "yaft_sample-expense-key";
const OTHER_KEY = "yaft_other-expense-key";

type ComponentRunner = ReturnType<typeof convexTest> & {
  runInComponent: (
    name: string,
    handler: (ctx: { db: { insert: (table: "sessions", doc: { userId: string; component: string }) => Promise<string> } }) => Promise<string>,
  ) => Promise<string>;
};

/** Made-up fixture: one bank account (no cash source yet), two categories, a rule, an API key. */
async function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    const otherUserId = await ctx.db.insert("users", { name: "Other User" });
    await ctx.db.insert("apiKeys", { userId, name: "test", hashedKey: await hashApiKey(KEY), prefix: KEY.slice(0, 11), createdAt: 0 });
    await ctx.db.insert("apiKeys", { userId: otherUserId, name: "other", hashedKey: await hashApiKey(OTHER_KEY), prefix: OTHER_KEY.slice(0, 11), createdAt: 0 });
    const bank = await ctx.db.insert("fundingSources", { userId, name: "Sample Bank", kind: "bank_account", issuer: "Bank", last4: "9999", order: 0 });
    const theirBank = await ctx.db.insert("fundingSources", { userId: otherUserId, name: "Theirs", kind: "bank_account", issuer: "Bank", order: 0 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const bills = await ctx.db.insert("categories", { userId, name: "Bills", kind: "spend", order: 1 });
    await ctx.db.insert("merchantRules", { userId, match: "exact", pattern: "SAMPLE TELCO", categoryId: bills, priority: 0, origin: "seed", status: "active", hits: 0, createdAt: 0 });
    return { userId, bank, theirBank, food, bills };
  });
  const sessionId = await (t as ComponentRunner).runInComponent("auth", (ctx) => ctx.db.insert("sessions", { userId: ids.userId, component: "auth" }));
  return { t, as: t.withIdentity({ subject: sessionId }), ...ids };
}

async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error instanceof ConvexError ? error.data : String(error);
  }
  throw new Error("expected an error");
}

function bankStatement(sourceId: Id<"fundingSources">, rows: { txnDate: string; description: string; amount: string }[]) {
  const total = rows.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0);
  return {
    sourceId,
    statementMonth: "2026-11",
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    file: { driveFileId: "sample-bank-nov", fileName: "sample-bank-nov.pdf" },
    totals: { debits: (total / 100).toFixed(2), credits: "0.00" },
    rows,
  };
}

describe("add expense (site)", () => {
  test("no source means Cash, created once; Marcus's category is not sent to review", async () => {
    const { t, as, food } = await setup();
    const first = await as.mutation(api.spending.expenses.add, { txnDate: "2026-11-02", description: "Hawker lunch", amount: "6.50", categoryId: food });
    const second = await as.mutation(api.spending.expenses.add, { txnDate: "2026-11-03", description: "Kopi", amount: "1.80" });
    expect(first).toEqual({ id: expect.any(String), needsReview: false, possibleDuplicate: false });

    const { rows, sources } = await t.run(async (ctx) => ({
      rows: await Promise.all([first.id, second.id].map((id) => ctx.db.get(id))),
      sources: await ctx.db.query("fundingSources").collect(),
    }));
    const cash = sources.filter((s) => s.kind === "cash");
    expect(cash).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sourceId: cash[0]._id, month: "2026-11", amountCents: 650, method: "cash", type: "purchase",
      categoryId: food, categorySource: "user", flags: [], needsReview: false, excluded: false,
    });
    expect(rows[0]).not.toHaveProperty("statementId");
    // No category: uncategorised, but never new_merchant for a row Marcus typed.
    expect(rows[1]).toMatchObject({ sourceId: cash[0]._id, flags: ["uncategorised"], needsReview: true });
  });

  test("an active rule sets the category; the card number is masked", async () => {
    const { t, as, bank, bills } = await setup();
    const telco = await as.mutation(api.spending.expenses.add, { sourceId: bank, method: "giro", txnDate: "2026-11-04", description: "sample telco", amount: "32" });
    const masked = await as.mutation(api.spending.expenses.add, { sourceId: bank, txnDate: "2026-11-04", description: "Refund 4111 1111 1111 1234", amount: "5" });
    const [telcoRow, maskedRow, rule] = await t.run(async (ctx) => [
      await ctx.db.get(telco.id),
      await ctx.db.get(masked.id),
      await ctx.db.query("merchantRules").first(),
    ] as const);
    expect(telcoRow).toMatchObject({ categoryId: bills, categorySource: "rule", method: "giro", flags: [], needsReview: false });
    expect(rule?.hits).toBe(1);
    expect(maskedRow?.description).toBe("Refund ••1234");
  });

  test("refuses a future date, a zero amount, bad text and another user's source", async () => {
    const { as, theirBank } = await setup();
    expect(await errorOf(as.mutation(api.spending.expenses.add, { txnDate: "2999-01-01", description: "X", amount: "1" }))).toMatchObject({ code: "future_date" });
    expect(await errorOf(as.mutation(api.spending.expenses.add, { txnDate: "2026-11-01", description: "X", amount: "0" }))).toMatchObject({ code: "bad_amount" });
    expect(await errorOf(as.mutation(api.spending.expenses.add, { txnDate: "2026-11-01", description: "X", amount: "1.234" }))).toMatchObject({ code: "bad_amount" });
    expect(await errorOf(as.mutation(api.spending.expenses.add, { txnDate: "2026-11-01", description: "  ", amount: "1" }))).toMatchObject({ code: "bad_input" });
    expect(await errorOf(as.mutation(api.spending.expenses.add, { txnDate: "2026-13-01", description: "X", amount: "1" }))).toMatchObject({ code: "bad_input" });
    expect(await errorOf(as.mutation(api.spending.expenses.add, { sourceId: theirBank, txnDate: "2026-11-01", description: "X", amount: "1" }))).toBe("Not found");
  });

  test("cash has no coverage row", async () => {
    const { as } = await setup();
    await as.mutation(api.spending.expenses.add, { txnDate: "2026-11-02", description: "Kopi", amount: "1.80" });
    const coverage = await as.query(api.spending.statements.coverage, { fromMonth: "2026-10", toMonth: "2026-11" });
    expect(coverage.sources.map((s) => s.name)).toEqual(["Sample Bank"]);
  });
});

describe("possible duplicates between manual and statement rows", () => {
  test("a manual PayNow is flagged with the bank row that arrives later, even with other text", async () => {
    const { t, as, userId, bank, food } = await setup();
    const manual = await as.mutation(api.spending.expenses.add, {
      sourceId: bank, method: "paynow", txnDate: "2026-11-10", description: "Dinner with Ali", amount: "48.00", categoryId: food,
    });
    expect(manual.possibleDuplicate).toBe(false);

    const result = await t.mutation(internal.spending.imports.importStatement, {
      userId,
      input: bankStatement(bank, [
        { txnDate: "2026-11-10", description: "PAYNOW TRANSFER ALI BIN SAMPLE", amount: "48.00" },
        { txnDate: "2026-11-10", description: "PAYNOW TRANSFER SOMEONE ELSE", amount: "12.00" },
      ]),
    });
    const rows = await t.run(async (ctx) => ({
      manual: await ctx.db.get(manual.id),
      imported: await ctx.db.query("spendingTransactions").withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!)).collect(),
    }));
    expect(rows.manual).toMatchObject({ flags: ["possible_duplicate"], needsReview: true });
    const byText = new Map(rows.imported.map((r) => [r.description, r]));
    expect(byText.get("PAYNOW TRANSFER ALI BIN SAMPLE")?.flags).toContain("possible_duplicate");
    expect(byText.get("PAYNOW TRANSFER SOMEONE ELSE")?.flags).not.toContain("possible_duplicate");
  });

  test("a manual row added after the statement is flagged with it; deleting one clears the other", async () => {
    const { t, as, userId, bank } = await setup();
    const result = await t.mutation(internal.spending.imports.importStatement, {
      userId,
      input: bankStatement(bank, [{ txnDate: "2026-11-12", description: "PAYNOW TRANSFER SAMPLE SHOP", amount: "20.00" }]),
    });
    const manual = await as.mutation(api.spending.expenses.add, { sourceId: bank, txnDate: "2026-11-12", description: "Sample shop", amount: "20" });
    expect(manual.possibleDuplicate).toBe(true);
    const bankRow = await t.run(async (ctx) =>
      ctx.db.query("spendingTransactions").withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!)).first(),
    );
    expect(bankRow?.flags).toContain("possible_duplicate");

    await as.mutation(api.spending.transactions.remove, { id: manual.id });
    const after = await t.run(async (ctx) => ctx.db.get(bankRow!._id));
    expect(after?.flags).not.toContain("possible_duplicate");
  });

  test("two manual rows with other text on the same day and amount are not twins", async () => {
    const { as } = await setup();
    await as.mutation(api.spending.expenses.add, { txnDate: "2026-11-02", description: "Kopi", amount: "1.80" });
    const tea = await as.mutation(api.spending.expenses.add, { txnDate: "2026-11-02", description: "Teh", amount: "1.80" });
    const kopiAgain = await as.mutation(api.spending.expenses.add, { txnDate: "2026-11-02", description: "Kopi", amount: "1.80" });
    expect(tea.possibleDuplicate).toBe(false);
    expect(kopiAgain.possibleDuplicate).toBe(true);
  });
});

describe("add_expense (MCP)", () => {
  test("an agent's category goes to review, and the row says so", async () => {
    const { t, bank, food } = await setup();
    const row = await t.mutation(api.spending.mcp.addExpense, {
      apiKey: KEY, sourceId: bank, method: "paynow", txnDate: "2026-11-05", description: "PayNow to sample hawker", amount: "8.40", categoryId: food,
    });
    expect(row).toMatchObject({
      amountCents: 840, amount: "S$8.40", source: "Sample Bank •• 9999", category: "Food", categorySource: "agent",
      method: "paynow", needsReview: true, statementId: null, possibleDuplicateOf: [],
    });
    // An agent's new merchant is news to Marcus.
    expect(row.flags).toContain("new_merchant");
  });

  test("a retry within a minute is refused unless allowDuplicate", async () => {
    const { t } = await setup();
    const args = { apiKey: KEY, txnDate: "2026-11-05", description: "Sample taxi", amount: "14.20" };
    await t.mutation(api.spending.mcp.addExpense, args);
    expect(await errorOf(t.mutation(api.spending.mcp.addExpense, args))).toMatchObject({ code: "duplicate_retry" });
    const again = await t.mutation(api.spending.mcp.addExpense, { ...args, allowDuplicate: true });
    expect(again.flags).toContain("possible_duplicate");
  });

  test("another user's source or category is unknown; a bad key is refused", async () => {
    const { t, theirBank, food } = await setup();
    const base = { txnDate: "2026-11-05", description: "X", amount: "1" };
    expect(await errorOf(t.mutation(api.spending.mcp.addExpense, { apiKey: KEY, sourceId: theirBank, ...base }))).toMatchObject({ code: "unknown_source" });
    expect(await errorOf(t.mutation(api.spending.mcp.addExpense, { apiKey: OTHER_KEY, categoryId: food, ...base }))).toMatchObject({ code: "unknown_category" });
    await expect(t.mutation(api.spending.mcp.addExpense, { apiKey: "yaft_wrong", ...base })).rejects.toThrow();
  });
});
