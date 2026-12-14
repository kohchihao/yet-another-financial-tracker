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

type RowInput = Partial<Doc<"spendingTransactions">> & {
  txnDate: string;
  description: string;
  amountCents: number;
};

/**
 * Made-up fixture: 2 cards, 3 categories, rows in Oct and Nov 2026, two
 * statements and two Drive files.
 */
async function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    const otherUserId = await ctx.db.insert("users", { name: "Other User" });
    const cardA = await ctx.db.insert("fundingSources", { userId, name: "Card A", kind: "credit_card", issuer: "Bank", last4: "1111", order: 0 });
    const cardB = await ctx.db.insert("fundingSources", { userId, name: "Card B", kind: "credit_card", issuer: "Bank", order: 1, activeFromMonth: "2026-10" });
    const oldCard = await ctx.db.insert("fundingSources", { userId, name: "Old Card", kind: "credit_card", issuer: "Bank", order: 2, archivedAt: 1 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const shopping = await ctx.db.insert("categories", { userId, name: "Shopping", kind: "spend", order: 1 });
    const payments = await ctx.db.insert("categories", { userId, name: "Payment/Credit", kind: "transfer", order: 2 });
    const nov = await ctx.db.insert("statements", { userId, sourceId: cardA, statementMonth: "2026-11", periodEnd: "2026-11-20", origin: "backfill", debitsCents: 0, creditsCents: 0, rowCount: 5, importedAt: 1 });
    await ctx.db.insert("statements", { userId, sourceId: cardB, statementMonth: "2026-10", periodEnd: "2026-10-20", origin: "mcp", debitsCents: 0, creditsCents: 0, rowCount: 2, importedAt: 2 });
    await ctx.db.insert("driveFiles", { userId, driveFileId: "f1", fileName: "a.pdf", status: "failed", reason: "total mismatch", attempts: 1, updatedAt: 1 });
    await ctx.db.insert("driveFiles", { userId, driveFileId: "f2", fileName: "b.pdf", status: "imported", attempts: 1, updatedAt: 1 });

    const add = (row: RowInput) =>
      ctx.db.insert("spendingTransactions", {
        userId,
        sourceId: cardA,
        month: row.txnDate.slice(0, 7),
        merchantKey: row.description,
        type: "purchase",
        method: "card",
        categorySource: "backfill",
        excluded: false,
        flags: [],
        needsReview: false,
        dedupeKey: `${row.txnDate}|${row.description}|${row.amountCents}`,
        createdAt: 0,
        ...row,
      });
    // November, card A
    await add({ txnDate: "2026-11-03", description: "SAMPLE NOODLES", amountCents: 1200, categoryId: food, statementId: nov });
    await add({ txnDate: "2026-11-10", description: "SAMPLE NOODLES", amountCents: 800, categoryId: food, statementId: nov });
    await add({ txnDate: "2026-11-05", description: "SAMPLE SHOP", amountCents: 5000, categoryId: shopping, statementId: nov });
    await add({ txnDate: "2026-11-06", description: "SAMPLE SHOP", amountCents: -1000, type: "refund", categoryId: shopping, statementId: nov });
    await add({ txnDate: "2026-11-15", description: "PAYMENT THANK YOU", amountCents: -30000, type: "bill_payment", excluded: true, categoryId: payments, statementId: nov });
    // November, card B: one uncategorised row that needs review
    await add({ txnDate: "2026-11-01", description: "MYSTERY SHOP", amountCents: 700, sourceId: cardB, categorySource: "none", flags: ["uncategorised"], needsReview: true });
    // October
    await add({ txnDate: "2026-10-30", description: "SAMPLE NOODLES", amountCents: 1500, categoryId: food, sourceId: cardB });
    await add({ txnDate: "2026-10-02", description: "SAMPLE SHOP", amountCents: 2500, categoryId: shopping, sourceId: cardB, flags: ["new_merchant"], needsReview: true });
    // Another user's row must never show.
    const otherCard = await ctx.db.insert("fundingSources", { userId: otherUserId, name: "Theirs", kind: "cash", issuer: "Cash", order: 0 });
    await ctx.db.insert("spendingTransactions", {
      userId: otherUserId, sourceId: otherCard, txnDate: "2026-11-04", month: "2026-11", description: "SAMPLE NOODLES",
      merchantKey: "SAMPLE NOODLES", amountCents: 999, type: "purchase", method: "cash", categorySource: "none",
      excluded: false, flags: [], needsReview: true, dedupeKey: "x", createdAt: 0,
    });
    return { userId, otherUserId, cardA, cardB, oldCard, food, shopping, payments };
  });
  const sessionId = await (t as ComponentRunner).runInComponent("auth", (ctx) =>
    ctx.db.insert("sessions", { userId: ids.userId, component: "auth" }),
  );
  return { t, as: t.withIdentity({ subject: sessionId }), ...ids };
}

const page = { numItems: 50, cursor: null };

async function listed(
  as: Awaited<ReturnType<typeof setup>>["as"],
  filters: Record<string, unknown> = {},
) {
  const result = await as.query(api.spending.transactions.list, { paginationOpts: page, ...filters });
  return result.page.map((row) => `${row.txnDate} ${row.description}`);
}

describe("transactions.list", () => {
  test("needs a signed-in user", async () => {
    const { t } = await setup();
    await expect(t.query(api.spending.transactions.list, { paginationOpts: page })).rejects.toThrow("Not signed in");
  });

  test("no filter: all of the user's rows, newest txn date first", async () => {
    const { as } = await setup();
    expect(await listed(as)).toEqual([
      "2026-11-15 PAYMENT THANK YOU",
      "2026-11-10 SAMPLE NOODLES",
      "2026-11-06 SAMPLE SHOP",
      "2026-11-05 SAMPLE SHOP",
      "2026-11-03 SAMPLE NOODLES",
      "2026-11-01 MYSTERY SHOP",
      "2026-10-30 SAMPLE NOODLES",
      "2026-10-02 SAMPLE SHOP",
    ]);
  });

  test("month only", async () => {
    const { as } = await setup();
    expect(await listed(as, { month: "2026-10" })).toEqual(["2026-10-30 SAMPLE NOODLES", "2026-10-02 SAMPLE SHOP"]);
  });

  test("card, with and without a month", async () => {
    const { as, cardB } = await setup();
    expect(await listed(as, { sourceId: cardB })).toEqual([
      "2026-11-01 MYSTERY SHOP",
      "2026-10-30 SAMPLE NOODLES",
      "2026-10-02 SAMPLE SHOP",
    ]);
    expect(await listed(as, { sourceId: cardB, month: "2026-11" })).toEqual(["2026-11-01 MYSTERY SHOP"]);
  });

  test("category, with month and card, and uncategorised", async () => {
    const { as, food, cardB } = await setup();
    expect(await listed(as, { categoryId: food })).toEqual([
      "2026-11-10 SAMPLE NOODLES",
      "2026-11-03 SAMPLE NOODLES",
      "2026-10-30 SAMPLE NOODLES",
    ]);
    expect(await listed(as, { categoryId: food, month: "2026-11" })).toHaveLength(2);
    expect(await listed(as, { categoryId: food, sourceId: cardB })).toEqual(["2026-10-30 SAMPLE NOODLES"]);
    expect(await listed(as, { uncategorised: true })).toEqual(["2026-11-01 MYSTERY SHOP"]);
  });

  test("flagged only, with month, card and category", async () => {
    const { as, cardB, shopping } = await setup();
    expect(await listed(as, { flaggedOnly: true })).toEqual(["2026-11-01 MYSTERY SHOP", "2026-10-02 SAMPLE SHOP"]);
    expect(await listed(as, { flaggedOnly: true, month: "2026-10" })).toEqual(["2026-10-02 SAMPLE SHOP"]);
    expect(await listed(as, { flaggedOnly: true, sourceId: cardB, categoryId: shopping })).toEqual(["2026-10-02 SAMPLE SHOP"]);
  });

  test("search text, with month and card filters", async () => {
    const { as, cardA } = await setup();
    expect((await listed(as, { search: "noodles" })).sort()).toEqual([
      "2026-10-30 SAMPLE NOODLES",
      "2026-11-03 SAMPLE NOODLES",
      "2026-11-10 SAMPLE NOODLES",
    ]);
    expect(await listed(as, { search: "noodles", month: "2026-11", sourceId: cardA })).toHaveLength(2);
    expect(await listed(as, { search: "shop", flaggedOnly: true })).toEqual(
      expect.arrayContaining(["2026-11-01 MYSTERY SHOP", "2026-10-02 SAMPLE SHOP"]),
    );
  });

  test("pages with a cursor", async () => {
    const { as } = await setup();
    const first = await as.query(api.spending.transactions.list, { paginationOpts: { numItems: 3, cursor: null } });
    const second = await as.query(api.spending.transactions.list, {
      paginationOpts: { numItems: 3, cursor: first.continueCursor },
    });
    expect(first.page).toHaveLength(3);
    expect(second.page.map((r) => r.txnDate)).toEqual(["2026-11-05", "2026-11-03", "2026-11-01"]);
  });

  test("rejects a bad month", async () => {
    const { as } = await setup();
    await expect(listed(as, { month: "2026-13" })).rejects.toThrow("Invalid month");
  });

  test("get returns the user's row only", async () => {
    const { t, as, otherUserId } = await setup();
    const theirs = await t.run(async (ctx) =>
      (await ctx.db.query("spendingTransactions").take(20)).find((r) => r.userId === otherUserId)!._id,
    );
    await expect(as.query(api.spending.transactions.get, { id: theirs })).rejects.toThrow("Not found");
  });
});

describe("summary", () => {
  test("monthSummary: net spend, change, top category and review count", async () => {
    const { as, shopping } = await setup();
    const nov = await as.query(api.spending.summary.monthSummary, { month: "2026-11" });
    // 1200 + 800 + 5000 - 1000 + 700; the bill payment is left out.
    expect(nov).toEqual({
      month: "2026-11",
      spendCents: 6700,
      previousSpendCents: 4000,
      changeCents: 2700,
      changeRatio: 2700 / 4000,
      rowCount: 5,
      topCategory: { categoryId: shopping, cents: 4000, count: 2 },
      reviewCount: 1,
    });
    const sep = await as.query(api.spending.summary.monthSummary, { month: "2026-09" });
    expect(sep).toMatchObject({ spendCents: 0, changeRatio: null, topCategory: null });
  });

  test("categoryBreakdown: largest first, uncategorised as null", async () => {
    const { as, food, shopping } = await setup();
    expect(await as.query(api.spending.summary.categoryBreakdown, { month: "2026-11" })).toEqual([
      { categoryId: shopping, cents: 4000, count: 2 },
      { categoryId: food, cents: 2000, count: 2 },
      { categoryId: null, cents: 700, count: 1 },
    ]);
  });

  test("monthlyTotals: every month in the range, with categories", async () => {
    const { as, food, shopping } = await setup();
    const totals = await as.query(api.spending.summary.monthlyTotals, { fromMonth: "2026-09", toMonth: "2026-11" });
    expect(totals.map((m) => [m.month, m.totalCents])).toEqual([
      ["2026-09", 0],
      ["2026-10", 4000],
      ["2026-11", 6700],
    ]);
    expect(totals[1].categories).toEqual([
      { categoryId: shopping, cents: 2500, count: 1 },
      { categoryId: food, cents: 1500, count: 1 },
    ]);
    await expect(
      as.query(api.spending.summary.monthlyTotals, { fromMonth: "2026-11", toMonth: "2026-10" }),
    ).rejects.toThrow("must not be after");
    await expect(
      as.query(api.spending.summary.monthlyTotals, { fromMonth: "2020-01", toMonth: "2026-10" }),
    ).rejects.toThrow("At most 36 months");
  });

  test("reviewCount over all months, for this user only", async () => {
    const { as } = await setup();
    expect(await as.query(api.spending.summary.reviewCount, {})).toEqual({ count: 2, capped: false });
  });
});

describe("statements", () => {
  test("list: newest statement month first", async () => {
    const { as } = await setup();
    const result = await as.query(api.spending.statements.list, { paginationOpts: page });
    expect(result.page.map((s) => s.statementMonth)).toEqual(["2026-11", "2026-10"]);
  });

  test("coverage: imported, missing and before start; archived cards without statements are hidden", async () => {
    const { as, cardA, cardB } = await setup();
    const grid = await as.query(api.spending.statements.coverage, { fromMonth: "2026-09", toMonth: "2026-11" });
    expect(grid.months).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(grid.sources.map((s) => [s.sourceId, s.name, s.last4, s.archived])).toEqual([
      [cardA, "Card A", "1111", false],
      [cardB, "Card B", undefined, false],
    ]);
    expect(grid.sources[0].cells.map((c) => c.status)).toEqual(["missing", "missing", "imported"]);
    expect(grid.sources[0].cells[2]).toMatchObject({ origin: "backfill", rowCount: 5 });
    expect(grid.sources[1].cells.map((c) => c.status)).toEqual(["before_start", "imported", "missing"]);
  });

  test("filesByStatus", async () => {
    const { as } = await setup();
    const failed = await as.query(api.spending.statements.filesByStatus, { status: "failed" });
    expect(failed.map((f) => [f.fileName, f.reason])).toEqual([["a.pdf", "total mismatch"]]);
  });
});
