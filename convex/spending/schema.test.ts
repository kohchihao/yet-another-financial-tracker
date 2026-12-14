/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "../schema";

const modules = import.meta.glob(["../**/*.ts", "!../**/*.test.ts"]);

test("spending tables accept a full statement and its rows", async () => {
  const t = convexTest(schema, modules);
  const result = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    const sourceId = await ctx.db.insert("fundingSources", {
      userId,
      name: "Sample Card",
      kind: "credit_card",
      issuer: "Sample Bank",
      last4: "0000",
      order: 0,
    });
    const categoryId = await ctx.db.insert("categories", {
      userId,
      name: "Food",
      kind: "spend",
      order: 0,
    });
    await ctx.db.insert("merchantRules", {
      userId,
      match: "prefix",
      pattern: "GRAB",
      categoryId,
      priority: 0,
      origin: "manual",
      status: "active",
      hits: 0,
      createdAt: 0,
    });
    const statementId = await ctx.db.insert("statements", {
      userId,
      sourceId,
      statementMonth: "2026-11",
      periodEnd: "2026-11-25",
      origin: "manual",
      debitsCents: 1230,
      creditsCents: 0,
      rowCount: 1,
      importedAt: 0,
    });
    await ctx.db.insert("driveFiles", {
      userId,
      driveFileId: "drive-file-1",
      fileName: "sample.pdf",
      status: "imported",
      statementId,
      attempts: 1,
      updatedAt: 0,
    });
    await ctx.db.insert("spendingTransactions", {
      userId,
      sourceId,
      statementId,
      txnDate: "2026-11-03",
      month: "2026-11",
      description: "GRAB* A-6XZ12 SINGAPORE SG",
      merchantKey: "GRAB",
      amountCents: 1230,
      type: "purchase",
      method: "card",
      categoryId,
      categorySource: "rule",
      excluded: false,
      flags: [],
      needsReview: false,
      dedupeKey: "src|2026-11-03|1230|GRAB|0",
      createdAt: 0,
    });

    const byMonth = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_month", (q) => q.eq("userId", userId).eq("month", "2026-11"))
      .take(10);
    const review = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_needsReview_and_txnDate", (q) =>
        q.eq("userId", userId).eq("needsReview", true),
      )
      .take(10);
    const statement = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_sourceId_and_statementMonth", (q) =>
        q.eq("userId", userId).eq("sourceId", sourceId).eq("statementMonth", "2026-11"),
      )
      .unique();
    return { byMonth: byMonth.length, review: review.length, statement: statement?._id };
  });
  expect(result).toEqual({ byMonth: 1, review: 0, statement: expect.any(String) });
});

test("schema rejects a source with an unknown kind", async () => {
  const t = convexTest(schema, modules);
  await expect(
    t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", {});
      await ctx.db.insert("fundingSources", {
        userId,
        name: "Bad",
        // @ts-expect-error not a valid kind
        kind: "debit_card",
        issuer: "X",
        order: 0,
      });
    }),
  ).rejects.toThrow();
});

test("CSPX transactions table is unchanged", async () => {
  const t = convexTest(schema, modules);
  const count = await t.run(async (ctx) => {
    await ctx.db.insert("transactions", {
      userId: "user-1",
      type: "BUY",
      date: "2026-11-03",
      priceUSD: 600,
      units: 1,
      transactionCostUSD: 1,
      investedCapitalUSD: 600,
      totalCapitalOutputUSD: 601,
      createdAt: 0,
    });
    return (await ctx.db.query("transactions").take(10)).length;
  });
  expect(count).toBe(1);
});
