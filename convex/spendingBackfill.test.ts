/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import type { FunctionReturnType } from "convex/server";
import { describe, expect, test } from "vitest";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { groupSheetRows, parseSheetCsv, sheetBatchRow, type SheetRow } from "./lib/spending/sheetCsv";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
type TestConvex = ReturnType<typeof convexTest>;

// Made-up rows in the sheet's format. Not real data.
const SAMPLE = [
  "Statement Month,Card,Card last 4,Txn Date,Post Date,Description,Category,Foreign Currency,Foreign Amount,Amount SGD,Type",
  "2026-09,Citi Rewards,1234,2026-08-17,,SAMPLE SHOP SG MP,Shopping,,,51.67,Purchase",
  "2026-09,Citi Rewards,1234,2026-08-18,,SAMPLE SHOP SINGAPORE MP,Shopping,,,10.00,Purchase",
  "2026-09,Citi Rewards,1234,2026-08-19,,SAMPLE COFFEE,Dining,,,5.50,Purchase",
  "2026-09,Citi Rewards,1234,2026-08-19,,SAMPLE COFFEE,Dining,,,5.50,Purchase",
  "2026-09,Citi Rewards,1234,2026-08-21,,PAYMENT - THANK YOU,Payment/Credit,,,-593.62,Payment",
  "2026-09,Citi Rewards,1234,2026-08-22,,SAMPLE SHOP SG MP,Shopping,,,-4.90,Refund",
  "2026-09,Citi Rewards,1234,2026-09-02,,SAMPLE APP,Online/Subscriptions,USD,96.00,126.28,Purchase",
  "2026-09,Citi Rewards,1234,2026-09-02,,CCY CONVERSION FEE SGD 1.20,Fees,,,1.20,Fee",
  "2026-10,Citi Rewards,1234,2026-09-21,,PAYMENT - THANK YOU,Payment/Credit,,,-200.00,Payment",
  "2026-10,Citi Rewards,1234,2026-09-25,,SAMPLE BUS,Transport,,,1.80,Purchase",
  "2026-10,UOB PPV,9876,2026-09-25,,SAMPLE BUS,Transport,,,2.10,Purchase",
  "2026-10,UOB PPV,9876,2026-09-26,,SAMPLE GROCER,Groceries,,,30.00,Purchase",
  "2026-10,UOB PPV,9876,2026-09-27,,SAMPLE GROCER,Shopping,,,12.00,Purchase",
].join("\n");

async function loadSample(t: TestConvex, rows: SheetRow[], batch = 200) {
  const { rows: all } = parseSheetCsv(SAMPLE);
  const categories = [...new Set(all.map((r) => r.category))].map((name) =>
    name === "Payment/Credit" ? { name, kind: "transfer" as const } : { name },
  );
  await t.mutation(internal.spending.backfill.seed, { categories });
  let inserted = 0;
  for (const group of groupSheetRows(rows)) {
    for (let start = 0; start < group.rows.length; start += batch) {
      const result = await t.mutation(internal.spending.backfill.importSheetBatch, {
        card: group.card,
        last4: group.last4,
        statementMonth: group.statementMonth,
        periodStart: group.periodStart,
        periodEnd: group.periodEnd,
        rows: group.rows.slice(start, start + batch).map(sheetBatchRow),
      });
      inserted += result.inserted;
    }
  }
  return inserted;
}

async function seedRules(t: TestConvex) {
  let cursor: string | null = null;
  let carry: FunctionReturnType<typeof internal.spending.backfill.seedRulesPage>["carry"] = null;
  let created = 0;
  for (;;) {
    const page: FunctionReturnType<typeof internal.spending.backfill.seedRulesPage> = await t.mutation(
      internal.spending.backfill.seedRulesPage,
      { paginationOpts: { numItems: 3, cursor }, carry },
    );
    created += page.created;
    if (page.isDone) return created;
    cursor = page.cursor;
    carry = page.carry;
  }
}

async function setup() {
  const t = convexTest(schema, modules);
  const userId: Id<"users"> = await t.run((ctx) => ctx.db.insert("users", { name: "Sample User" }));
  return { t, userId };
}

describe("backfill", () => {
  test("imports statements with totals, last 4, categories and excluded payments", async () => {
    const { t } = await setup();
    const { rows } = parseSheetCsv(SAMPLE);
    expect(await loadSample(t, rows, 3)).toBe(13);

    const summary = await t.query(internal.spending.backfill.summary, {});
    const byKey = Object.fromEntries(summary.map((s) => [`${s.statementMonth} ${s.card}`, s]));
    expect(byKey["2026-09 Citi Rewards"]).toMatchObject({
      origin: "backfill",
      rowCount: 8,
      debitsCents: 5167 + 1000 + 550 + 550 + 12628 + 120,
      creditsCents: 59362 + 490,
      spendCents: 5167 + 1000 + 550 + 550 + 12628 + 120,
    });
    expect(byKey["2026-10 UOB PPV"]).toMatchObject({ rowCount: 3, spendCents: 4410 });

    const data = await t.run(async (ctx) => ({
      sources: await ctx.db.query("fundingSources").take(10),
      statements: await ctx.db.query("statements").take(10),
      rows: await ctx.db.query("spendingTransactions").take(50),
      categories: await ctx.db.query("categories").take(20),
    }));
    expect(Object.fromEntries(data.sources.map((s) => [s.name, s.last4]))).toEqual({
      "UOB PPV": "9876",
      "Citi PremierMiles": undefined,
      "Citi Rewards": "1234",
      "OCBC 365": undefined,
    });
    const sep = data.statements.find((s) => s.statementMonth === "2026-09")!;
    expect([sep.periodStart, sep.periodEnd]).toEqual(["2026-08-17", "2026-09-02"]);

    const payment = data.rows.find((r) => r.type === "bill_payment")!;
    expect(payment).toMatchObject({ excluded: true, amountCents: -59362, month: "2026-08", categorySource: "backfill" });
    expect(data.rows.every((r) => r.flags.length === 0 && !r.needsReview && r.method === "card")).toBe(true);
    const app = data.rows.find((r) => r.description === "SAMPLE APP")!;
    expect(app).toMatchObject({ foreignCurrency: "USD", foreignAmount: 96, amountCents: 12628 });
    expect(data.categories.find((c) => c.name === "Payment/Credit")?.kind).toBe("transfer");
  });

  test("running again adds nothing, and two same coffees stay two rows", async () => {
    const { t } = await setup();
    const { rows } = parseSheetCsv(SAMPLE);
    expect(await loadSample(t, rows)).toBe(13);
    expect(await loadSample(t, rows)).toBe(0);
    const summary = await t.query(internal.spending.backfill.summary, {});
    expect(summary.reduce((n, s) => n + s.rowCount, 0)).toBe(13);
    const coffees = await t.run((ctx) =>
      ctx.db
        .query("spendingTransactions")
        .filter((q) => q.eq(q.field("description"), "SAMPLE COFFEE"))
        .take(10),
    );
    expect(coffees).toHaveLength(2);
  });

  test("stops on an unknown card, a different last 4 or an unknown category", async () => {
    const { t } = await setup();
    await t.mutation(internal.spending.backfill.seed, { categories: [{ name: "Dining" }] });
    const base = { statementMonth: "2026-09", periodStart: "2026-08-01", periodEnd: "2026-08-31" };
    const row = {
      txnDate: "2026-08-01",
      description: "SAMPLE",
      merchantKey: "SAMPLE",
      category: "Dining",
      amountCents: 100,
      type: "purchase" as const,
      excluded: false,
      occurrence: 0,
    };
    await expect(
      t.mutation(internal.spending.backfill.importSheetBatch, { ...base, card: "Nope", rows: [row] }),
    ).rejects.toThrow("Run seed first");
    await t.mutation(internal.spending.backfill.importSheetBatch, { ...base, card: "OCBC 365", last4: "1111", rows: [row] });
    await expect(
      t.mutation(internal.spending.backfill.importSheetBatch, { ...base, card: "OCBC 365", last4: "2222", rows: [row] }),
    ).rejects.toThrow("last 4 1111");
    await expect(
      t.mutation(internal.spending.backfill.importSheetBatch, {
        ...base,
        card: "OCBC 365",
        rows: [{ ...row, category: "Pets" }],
      }),
    ).rejects.toThrow("Unknown categories: Pets");
  });

  test("leaves a month alone when a real statement already covers it", async () => {
    const { t, userId } = await setup();
    const { rows } = parseSheetCsv(SAMPLE);
    await t.mutation(internal.spending.backfill.seed, { categories: [] });
    await t.run(async (ctx) => {
      const source = (await ctx.db.query("fundingSources").take(10)).find((s) => s.name === "UOB PPV")!;
      await ctx.db.insert("statements", {
        userId,
        sourceId: source._id,
        statementMonth: "2026-10",
        periodEnd: "2026-09-30",
        origin: "mcp",
        debitsCents: 0,
        creditsCents: 0,
        rowCount: 0,
        importedAt: 0,
      });
    });
    const uob = rows.filter((r) => r.card === "UOB PPV");
    expect(await loadSample(t, uob)).toBe(0);
  });

  test("seeds exact rules for keys with 2+ rows in one category, across pages", async () => {
    const { t } = await setup();
    const { rows } = parseSheetCsv(SAMPLE);
    await loadSample(t, rows);
    expect(await seedRules(t)).toBe(4);
    expect(await seedRules(t)).toBe(0);

    const rules = await t.run(async (ctx) => {
      const all = await ctx.db.query("merchantRules").take(20);
      const categories = await ctx.db.query("categories").take(20);
      const name = (id: Id<"categories">) => categories.find((c) => c._id === id)?.name;
      return all
        .map((r) => ({ pattern: r.pattern, category: name(r.categoryId), setType: r.setType, setExcluded: r.setExcluded, hits: r.hits, origin: r.origin, status: r.status }))
        .sort((a, b) => a.pattern.localeCompare(b.pattern));
    });
    // SAMPLE SHOP MP: 3 rows, one category (the refund too). SAMPLE BUS: 2 rows.
    // SAMPLE GROCER: two categories, so no rule. SAMPLE COFFEE: 2 rows.
    expect(rules).toEqual([
      { pattern: "PAYMENT THANK YOU", category: "Payment/Credit", setType: "bill_payment", setExcluded: true, hits: 2, origin: "seed", status: "active" },
      { pattern: "SAMPLE BUS", category: "Transport", setType: undefined, setExcluded: undefined, hits: 2, origin: "seed", status: "active" },
      { pattern: "SAMPLE COFFEE", category: "Dining", setType: undefined, setExcluded: undefined, hits: 2, origin: "seed", status: "active" },
      { pattern: "SAMPLE SHOP MP", category: "Shopping", setType: undefined, setExcluded: undefined, hits: 3, origin: "seed", status: "active" },
    ]);
  });
});
