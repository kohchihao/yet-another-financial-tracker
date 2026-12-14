/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { ImportErrorData, ImportStatementInput } from "./lib/spending/importStatement";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

type Row = ImportStatementInput["rows"][number];

/**
 * Made-up fixture: one card with October history (a monthly streaming
 * charge at 12.98 twice), three categories and two rules (one active,
 * one only suggested).
 */
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    const otherUserId = await ctx.db.insert("users", { name: "Other User" });
    const card = await ctx.db.insert("fundingSources", { userId, name: "Card A", kind: "credit_card", issuer: "Bank", last4: "1111", order: 0 });
    const cash = await ctx.db.insert("fundingSources", { userId, name: "Cash", kind: "cash", issuer: "Cash", order: 1 });
    const theirCard = await ctx.db.insert("fundingSources", { userId: otherUserId, name: "Theirs", kind: "credit_card", issuer: "Bank", order: 0 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const fun = await ctx.db.insert("categories", { userId, name: "Entertainment", kind: "spend", order: 1 });
    const bills = await ctx.db.insert("categories", { userId, name: "Payment/Credit", kind: "transfer", order: 2 });
    await ctx.db.insert("categories", { userId, name: "Old", kind: "spend", order: 3, archivedAt: 1 });
    const rule = { userId, match: "exact" as const, priority: 0, origin: "seed" as const, hits: 0, createdAt: 0 };
    const cafeRule = await ctx.db.insert("merchantRules", { ...rule, pattern: "SAMPLE CAFE", categoryId: food, status: "active" });
    const payRule = await ctx.db.insert("merchantRules", {
      ...rule, match: "prefix", pattern: "PAYMENT", categoryId: bills, setType: "bill_payment", setExcluded: true, status: "active",
    });
    await ctx.db.insert("merchantRules", { ...rule, pattern: "SAMPLE BOOKS", categoryId: fun, status: "suggested", origin: "agent" });
    const history = (txnDate: string, description: string, amountCents: number, extra: Partial<Doc<"spendingTransactions">> = {}) =>
      ctx.db.insert("spendingTransactions", {
        userId, sourceId: card, txnDate, month: txnDate.slice(0, 7), description, merchantKey: description, amountCents,
        type: "purchase", method: "card", categoryId: fun, categorySource: "backfill", excluded: false, flags: [],
        needsReview: false, dedupeKey: `${txnDate}|${description}|${amountCents}`, createdAt: 0, ...extra,
      });
    await history("2026-10-04", "STREAMFLIX.COM", 1298);
    await history("2026-11-04", "STREAMFLIX.COM", 1298);
    await history("2026-11-10", "SAMPLE CAFE", 450, { categoryId: food });
    return { userId, otherUserId, card, cash, theirCard, food, fun, bills, cafeRule, payRule };
  });
  return { t, ...ids };
}

function input(sourceId: Id<"fundingSources">, rows: Row[], extra: Partial<ImportStatementInput> = {}): ImportStatementInput {
  const cents = rows.map((row) => Math.round(Number(row.amount.replace(/,/g, "")) * 100));
  const debits = cents.filter((c) => c > 0).reduce((a, c) => a + c, 0);
  const credits = -cents.filter((c) => c < 0).reduce((a, c) => a + c, 0);
  return {
    sourceId,
    statementMonth: "2026-12",
    periodEnd: "2026-12-20",
    file: { driveFileId: "drive-file-1", fileMd5: "md5-1", fileName: "card-a-dec.pdf" },
    totals: { debits: (debits / 100).toFixed(2), credits: (credits / 100).toFixed(2) },
    rows,
    agentLabel: "Test agent",
    ...extra,
  };
}

const DEC_ROWS: Row[] = [
  { txnDate: "2026-12-02", description: "SAMPLE CAFE SINGAPORE", amount: "6.80" },
  { txnDate: "2026-12-04", description: "STREAMFLIX.COM 8001234567 NL", amount: "15.98" },
  { txnDate: "2026-12-05", description: "SAMPLE BOOKS", amount: "32.00", suggestedCategory: "entertainment" },
  { txnDate: "2026-12-06", description: "SKYHOP AIR KUALA LUMPUR MY", amount: "184.00", foreignCurrency: "myr", foreignAmount: "541.18" },
  { txnDate: "2026-12-06", description: "ADMIN FEE", amount: "1.84" },
  { txnDate: "2026-12-08", description: "NEW PLACE", amount: "9.40", suggestedCategory: "Not a category" },
  { txnDate: "2026-12-10", description: "PAYMENT - THANK YOU", amount: "-1,000.00" },
];

async function expectImportError(promise: Promise<unknown>, code: ImportErrorData["code"]): Promise<ImportErrorData> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConvexError);
  const data = (error as ConvexError<ImportErrorData>).data;
  expect(data.code).toBe(code);
  return data;
}

async function counts(t: Awaited<ReturnType<typeof setup>>["t"]) {
  return t.run(async (ctx) => ({
    statements: (await ctx.db.query("statements").collect()).length,
    rows: (await ctx.db.query("spendingTransactions").collect()).length,
    files: (await ctx.db.query("driveFiles").collect()).length,
  }));
}

describe("import: totals match", () => {
  test("writes the statement, rows and file, applying rules then the agent's guess", async () => {
    const { t, userId, card, food, fun, bills, cafeRule, payRule } = await setup();
    const result = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS) });

    expect(result.status).toBe("imported");
    expect(result.rowCount).toBe(7);
    expect(result.debitsCents).toBe(680 + 1598 + 3200 + 18400 + 184 + 940);
    expect(result.creditsCents).toBe(100000);
    expect(result.categoriesApplied).toEqual({ rule: 2, agent: 1, none: 4 });
    expect(result.warnings.join(" ")).toContain('"Not a category"');

    const stored = await t.run(async (ctx) => ({
      statement: await ctx.db.get(result.statementId!),
      rows: await ctx.db
        .query("spendingTransactions")
        .withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!))
        .collect(),
      file: await ctx.db.query("driveFiles").unique(),
      rules: [await ctx.db.get(cafeRule), await ctx.db.get(payRule)],
    }));
    expect(stored.statement).toMatchObject({ origin: "manual", rowCount: 7, agentLabel: "Test agent", driveFileId: "drive-file-1" });
    expect(stored.file).toMatchObject({ status: "imported", statementId: result.statementId, fileMd5: "md5-1", attempts: 1 });
    expect(stored.rules.map((r) => r?.hits)).toEqual([1, 1]);

    const byText = new Map(stored.rows.map((row) => [row.description, row]));
    expect(byText.get("SAMPLE CAFE SINGAPORE")).toMatchObject({ categoryId: food, categorySource: "rule", needsReview: false, flags: [] });
    expect(byText.get("SAMPLE BOOKS")).toMatchObject({ categoryId: fun, categorySource: "agent", needsReview: true });
    expect(byText.get("NEW PLACE")).toMatchObject({ categorySource: "none" });
    expect(byText.get("NEW PLACE")).not.toHaveProperty("categoryId");
    expect(byText.get("PAYMENT - THANK YOU")).toMatchObject({ categoryId: bills, type: "bill_payment", excluded: true });
    expect(byText.get("SKYHOP AIR KUALA LUMPUR MY")).toMatchObject({ foreignCurrency: "MYR", foreignAmount: 541.18, month: "2026-12", method: "card" });
  });

  test("a suggested rule never applies", async () => {
    const { t, userId, card } = await setup();
    await t.mutation(internal.spending.imports.importStatement, {
      userId,
      input: input(card, [{ txnDate: "2026-12-05", description: "SAMPLE BOOKS", amount: "32.00" }]),
    });
    const books = await t.run(async (ctx) =>
      (await ctx.db.query("spendingTransactions").collect()).find((r) => r.description === "SAMPLE BOOKS"),
    );
    expect(books).toMatchObject({ categorySource: "none", flags: ["uncategorised", "new_merchant"] });
  });

  test("checks the balances when both are given", async () => {
    const { t, userId, card } = await setup();
    const rows: Row[] = [{ txnDate: "2026-12-02", description: "SAMPLE CAFE", amount: "10.00" }];
    const good = input(card, rows, {});
    good.totals = { ...good.totals, openingBalance: "100.00", closingBalance: "110.00" };
    const result = await t.mutation(internal.spending.imports.importStatement, { userId, input: { ...good, dryRun: true } });
    expect(result.status).toBe("preview");

    const bad = { ...good, totals: { ...good.totals, closingBalance: "109.00" } };
    const error = await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: bad }), "total_mismatch");
    expect(error).toMatchObject({ side: "balance", expectedCents: 10900, gotCents: 11000 });
  });
});

describe("import: totals mismatch", () => {
  test("refuses the whole import with the gap, and writes nothing", async () => {
    const { t, userId, card } = await setup();
    const before = await counts(t);
    const missedRow = input(card, DEC_ROWS);
    missedRow.rows = DEC_ROWS.slice(1); // the agent missed a row at a page break

    const debits = await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: missedRow }), "total_mismatch");
    expect(debits).toMatchObject({ side: "debits", expectedCents: 25002, gotCents: 25002 - 680 });
    expect(debits.message).toContain("S$250.02");

    const wrongSign = input(card, DEC_ROWS);
    wrongSign.totals = { ...wrongSign.totals, credits: "999.00" };
    const credits = await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: wrongSign }), "total_mismatch");
    expect(credits).toMatchObject({ side: "credits", expectedCents: 99900, gotCents: 100000 });

    expect(await counts(t)).toEqual(before);
  });

  test("names the row of a bad amount", async () => {
    const { t, userId, card } = await setup();
    const bad = input(card, [{ txnDate: "2026-12-02", description: "SAMPLE CAFE", amount: "1.00" }]);
    bad.rows = [...bad.rows, { txnDate: "2026-12-03", description: "X", amount: "12.345" }];
    const error = await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: bad }), "bad_amount");
    expect(error.index).toBe(1);
  });
});

describe("import: retry and dry run", () => {
  test("a dry run previews and writes nothing", async () => {
    const { t, userId, card } = await setup();
    const before = await counts(t);
    const preview = await t.mutation(internal.spending.imports.importStatement, { userId, input: { ...input(card, DEC_ROWS), dryRun: true } });
    expect(preview).toMatchObject({ status: "preview", statementId: null, rowCount: 7 });
    expect(preview.reviewRows.map((r) => r.description)).toContain("SAMPLE BOOKS");
    expect(await counts(t)).toEqual(before);
  });

  test("the same Drive file again is already_imported and writes nothing", async () => {
    const { t, userId, card } = await setup();
    const first = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS) });
    const after = await counts(t);

    const again = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS) });
    expect(again).toMatchObject({ status: "already_imported", statementId: first.statementId, rowCount: 0 });

    const sameMd5 = input(card, DEC_ROWS, { statementMonth: "2027-01", file: { driveFileId: "copy-of-file", fileMd5: "md5-1", fileName: "copy.pdf" } });
    const copy = await t.mutation(internal.spending.imports.importStatement, { userId, input: sameMd5 });
    expect(copy.status).toBe("already_imported");
    expect(copy.warnings[0]).toContain("card-a-dec.pdf");
    expect(await counts(t)).toEqual(after);
  });

  test("a file recorded as failed can be imported, and its record is reused", async () => {
    const { t, userId, card } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("driveFiles", { userId, driveFileId: "drive-file-1", fileName: "card-a-dec.pdf", status: "failed", reason: "total mismatch", attempts: 1, updatedAt: 0 }),
    );
    const result = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS) });
    expect(result.status).toBe("imported");
    const files = await t.run((ctx) => ctx.db.query("driveFiles").collect());
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ status: "imported", attempts: 2, statementId: result.statementId });
    expect(files[0]).not.toHaveProperty("reason");
  });
});

describe("import: duplicates", () => {
  test("a second statement for the same card and month is refused", async () => {
    const { t, userId, card } = await setup();
    const first = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS) });
    const other = input(card, DEC_ROWS, { file: { driveFileId: "another-file", fileName: "other.pdf" } });
    const error = await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: other }), "statement_exists");
    expect(error.statementId).toBe(first.statementId);
  });

  test("a row matching a manual row is flagged, and so is the manual row", async () => {
    const { t, userId, card, food } = await setup();
    const manual = await t.run((ctx) =>
      ctx.db.insert("spendingTransactions", {
        userId, sourceId: card, txnDate: "2026-12-02", month: "2026-12", description: "SAMPLE CAFE", merchantKey: "SAMPLE CAFE",
        amountCents: 680, type: "purchase", method: "card", categoryId: food, categorySource: "user", excluded: false,
        flags: [], needsReview: false, reviewedAt: 5, dedupeKey: "manual", createdAt: 0,
      }),
    );
    const result = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS) });
    expect(result.flagCounts.possible_duplicate).toBe(1);
    const manualAfter = await t.run((ctx) => ctx.db.get(manual));
    expect(manualAfter).toMatchObject({ flags: ["possible_duplicate"], needsReview: true });
    expect(manualAfter).not.toHaveProperty("reviewedAt");
  });

  test("two identical rows on one statement are both kept, unflagged", async () => {
    const { t, userId, card } = await setup();
    const rows: Row[] = [
      { txnDate: "2026-12-02", description: "SAMPLE CAFE", amount: "4.50" },
      { txnDate: "2026-12-02", description: "SAMPLE CAFE", amount: "4.50" },
    ];
    const result = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, rows) });
    expect(result.rowCount).toBe(2);
    expect(result.flagCounts.possible_duplicate).toBe(0);
    const keys = await t.run(async (ctx) =>
      (await ctx.db.query("spendingTransactions").withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!)).collect()).map((r) => r.dedupeKey),
    );
    expect(new Set(keys).size).toBe(2);
  });
});

describe("import: flags", () => {
  test("sets new_merchant, price_change and fx_fee where they apply", async () => {
    const { t, userId, card } = await setup();
    const rows = [...DEC_ROWS, { txnDate: "2026-12-11", description: "NEW PLACE", amount: "3.00" }];
    const result = await t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, rows) });
    const stored = await t.run((ctx) =>
      ctx.db.query("spendingTransactions").withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!)).collect(),
    );
    const flagsOf = (description: string) => stored.filter((r) => r.description === description).map((r) => r.flags);

    expect(flagsOf("STREAMFLIX.COM 8001234567 NL")).toEqual([["uncategorised", "price_change"]]);
    expect(flagsOf("SAMPLE BOOKS")).toEqual([["new_merchant"]]);
    expect(flagsOf("SAMPLE CAFE SINGAPORE")).toEqual([[]]);
    expect(flagsOf("ADMIN FEE")).toEqual([["uncategorised", "new_merchant", "fx_fee"]]);
    expect(flagsOf("SKYHOP AIR KUALA LUMPUR MY")).toEqual([["uncategorised", "new_merchant"]]);
    // Only the first row of a new merchant in one import is new.
    expect(flagsOf("NEW PLACE")).toEqual([["uncategorised", "new_merchant"], ["uncategorised"]]);
    // Excluded rows are not new merchants.
    expect(flagsOf("PAYMENT - THANK YOU")).toEqual([[]]);
    expect(result.flagCounts).toEqual({ uncategorised: 5, new_merchant: 4, possible_duplicate: 0, fx_fee: 1, price_change: 1 });
    expect(result.needsReview).toBe(6);
  });

  test("stores only the last 4 digits of a card number in a description", async () => {
    const { t, userId, card } = await setup();
    const result = await t.mutation(internal.spending.imports.importStatement, {
      userId,
      input: input(card, [{ txnDate: "2026-12-02", description: "SAMPLE CAFE 4111 1111 1111 1234", amount: "4.50" }]),
    });
    const row = await t.run((ctx) => ctx.db.query("spendingTransactions").withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!)).unique());
    expect(row?.description).toBe("SAMPLE CAFE ••1234");
    expect(row?.description).not.toContain("4111");
  });
});

describe("import: ownership and input", () => {
  test("another user's or an unknown source is unknown_source", async () => {
    const { t, userId, theirCard } = await setup();
    await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: input(theirCard, DEC_ROWS) }), "unknown_source");
    await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: { ...input(theirCard, DEC_ROWS), sourceId: "nope" } }), "unknown_source");
  });

  test("bad dates and months are bad_input", async () => {
    const { t, userId, card } = await setup();
    await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: input(card, DEC_ROWS, { statementMonth: "2026-13" }) }), "bad_input");
    const badDate = input(card, [{ txnDate: "2026-02-30", description: "SAMPLE CAFE", amount: "1.00" }]);
    const error = await expectImportError(t.mutation(internal.spending.imports.importStatement, { userId, input: badDate }), "bad_input");
    expect(error.index).toBe(0);
  });

  test("a cash source defaults the method to cash", async () => {
    const { t, userId, cash } = await setup();
    const result = await t.mutation(internal.spending.imports.importStatement, {
      userId,
      input: input(cash, [{ txnDate: "2026-12-02", description: "HAWKER", amount: "5.00" }]),
    });
    const row = await t.run((ctx) => ctx.db.query("spendingTransactions").withIndex("by_statementId", (q) => q.eq("statementId", result.statementId!)).unique());
    expect(row?.method).toBe("cash");
  });
});
