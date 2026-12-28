/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import type { FunctionArgs } from "convex/server";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import * as cardsModule from "./cards";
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

/** A test client signed in as a new user (Convex Auth v2: the identity subject is a session id). */
async function signedInUser(t: TestConvex) {
  const userId = await t.run((ctx) => ctx.db.insert("users", {}));
  const sessionId = await (t as ComponentRunner).runInComponent("auth", (ctx) =>
    ctx.db.insert("sessions", { userId, component: "auth" }),
  );
  return { userId, as: t.withIdentity({ subject: sessionId }) };
}

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  return t;
}

const UOB = { issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" };

test("card functions need a session; there is no delete", async () => {
  const t = setup();
  await expect(t.mutation(api.cards.addCard, UOB)).rejects.toThrow("Unauthenticated");
  expect(await t.query(api.cards.listCards, {})).toEqual([]);
  expect(Object.keys(cardsModule).sort()).toEqual(["addCard", "listCards", "moveCard", "renameCard"]);
});

test("addCard validates fields and keeps issuer + last4 unique per user", async () => {
  const t = setup();
  const { as } = await signedInUser(t);
  for (const [bad, error] of [
    [{ ...UOB, last4: "482" }, "Last 4 digits must be exactly 4 digits."],
    [{ ...UOB, last4: "48a1" }, "Last 4 digits must be exactly 4 digits."],
    [{ ...UOB, issuer: "  " }, "Issuer must be 1–40 characters."],
    [{ ...UOB, label: " " }, "Label must be 1–40 characters."],
    [{ ...UOB, product: "x".repeat(41) }, "Product must be 1–40 characters."],
  ] as const) {
    expect(await as.mutation(api.cards.addCard, bad)).toEqual({ ok: false, error });
  }

  expect(await as.mutation(api.cards.addCard, { ...UOB, issuer: " UOB ", last4: " 4821 " })).toMatchObject({
    ok: true,
  });
  expect(await as.mutation(api.cards.addCard, { ...UOB, label: "Again" })).toEqual({
    ok: false,
    error: "You already have a UOB card ending 4821.",
  });
  // Same digits at another issuer, and the same card for another user, are fine.
  await as.mutation(api.cards.addCard, { issuer: "Citi", product: "Rewards", last4: "4821", label: "Citi Rewards" });
  await (await signedInUser(t)).as.mutation(api.cards.addCard, UOB);

  expect((await as.query(api.cards.listCards, {})).map(({ issuer, last4, label }) => [issuer, last4, label])).toEqual([
    ["UOB", "4821", "UOB PPV"],
    ["Citi", "4821", "Citi Rewards"],
  ]);
});

test("rename and move only the owner's cards; move renumbers the order", async () => {
  const t = setup();
  const { as } = await signedInUser(t);
  const ids: Id<"cards">[] = [];
  for (const last4 of ["1111", "2222", "3333"]) {
    const added = await as.mutation(api.cards.addCard, { ...UOB, last4, label: `Card ${last4}` });
    if (!added.ok) throw new Error(added.error);
    ids.push(added.id);
  }
  await as.mutation(api.cards.renameCard, { id: ids[0], label: "  Groceries card " });
  await as.mutation(api.cards.moveCard, { id: ids[2], direction: "up" });
  await as.mutation(api.cards.moveCard, { id: ids[0], direction: "up" }); // already first: no-op
  expect((await as.query(api.cards.listCards, {})).map((c) => c.label)).toEqual([
    "Groceries card",
    "Card 3333",
    "Card 2222",
  ]);
  expect((await t.run((ctx) => ctx.db.query("cards").collect())).map((c) => c.sortOrder).sort()).toEqual([0, 1, 2]);

  const other = await signedInUser(t);
  await expect(other.as.mutation(api.cards.renameCard, { id: ids[0], label: "Mine now" })).rejects.toThrow(
    "Card not found.",
  );
  await expect(other.as.mutation(api.cards.moveCard, { id: ids[0], direction: "down" })).rejects.toThrow(
    "Card not found.",
  );
  expect(await as.mutation(api.cards.renameCard, { id: ids[0], label: "" })).toEqual({
    ok: false,
    error: "Label must be 1–40 characters.",
  });
});

test("spendingDashboard: signed out is null; signed in returns the month's figures, chart and rows", async () => {
  const t = setup();
  expect(await t.query(api.statements.spendingDashboard, {})).toBeNull();
  const { userId, as } = await signedInUser(t);
  expect(await as.query(api.statements.spendingDashboard, {})).toMatchObject({
    hasStatements: false,
    rows: [],
    cardCount: 0,
  });

  const added = await as.mutation(api.cards.addCard, UOB);
  if (!added.ok) throw new Error(added.error);
  const cardId = added.id;
  await t.run(async (ctx) => {
    const base = {
      userId,
      cardId,
      statementMonth: "",
      periodStart: "",
      periodEnd: "",
      printedTotalCents: 0,
      source: { kind: "pdf" as const, sha256: "0".repeat(64) },
      rowCount: 0,
      importedAt: 0,
    };
    const nov = await ctx.db.insert("statements", { ...base, statementMonth: "2026-11" });
    const dec = await ctx.db.insert("statements", { ...base, statementMonth: "2026-12" });
    const row = {
      userId,
      cardId,
      merchantKey: "",
      category: "Subscriptions" as const,
      kind: "purchase" as const,
      excluded: false,
      dismissedFlags: [],
    };
    await ctx.db.insert("spendRows", {
      ...row,
      statementId: nov,
      txnDate: "2026-11-10",
      description: "NETFLIX.COM",
      merchantKey: "NETFLIX.COM",
      amountCents: 2398,
    });
    await ctx.db.insert("spendRows", {
      ...row,
      statementId: dec,
      txnDate: "2026-12-10",
      description: "NETFLIX.COM",
      merchantKey: "NETFLIX.COM",
      amountCents: 2598,
    });
    await ctx.db.insert("spendRows", {
      ...row,
      statementId: dec,
      txnDate: "2026-12-11",
      description: "FOREIGN TXN FEE",
      merchantKey: "FOREIGN TXN FEE",
      category: "Fees",
      kind: "fee",
      amountCents: 1308,
    });
    await ctx.db.insert("spendRows", {
      ...row,
      statementId: dec,
      txnDate: "2026-12-12",
      description: "PAYMENT",
      merchantKey: "PAYMENT",
      category: "Other",
      kind: "payment",
      amountCents: -50000,
    });
  });

  const dash = await as.query(api.statements.spendingDashboard, {});
  expect(dash).toMatchObject({
    month: "2026-12",
    months: ["2026-12", "2026-11"],
    hasStatements: true,
    outgoingCents: 3906,
    previousMonthCents: 2398,
    changeCents: 1508,
    feesCents: 1308,
    topCategory: { category: "Subscriptions", cents: 2598 },
    flaggedCount: 2,
    statementsImported: 1,
    cardCount: 1,
  });
  expect(dash!.chart.points).toHaveLength(12);
  expect(dash!.chart.points.slice(-2)).toEqual([
    { month: "2026-11", byCard: { [cardId]: 2398 } },
    { month: "2026-12", byCard: { [cardId]: 3906 } },
  ]);
  // Outgoing rows only (the payment is hidden), newest first, with flags.
  expect(dash!.rows.map((r) => [r.description, r.flags])).toEqual([
    ["FOREIGN TXN FEE", ["fx_fee"]],
    ["NETFLIX.COM", ["price_up"]],
  ]);
  expect(dash!.rows[0].card).toEqual({ label: "UOB PPV", last4: "4821" });
  expect(await as.query(api.statements.spendingDashboard, { month: "2026-11" })).toMatchObject({
    month: "2026-11",
    statementsImported: 1,
    outgoingCents: 2398,
  });
});

// --- Transactions page: statements.transactions / exportTransactions and the web edits ---

type Row = {
  day: string;
  description: string;
  cents: number;
  kind?: "purchase" | "fee" | "payment";
  category?: Doc<"spendRows">["category"];
};

async function seedRows(t: TestConvex, userId: Id<"users">, cardId: Id<"cards">, rows: Row[]) {
  return t.run(async (ctx) => {
    const statementId = await ctx.db.insert("statements", {
      userId,
      cardId,
      statementMonth: "2026-12",
      periodStart: "",
      periodEnd: "",
      printedTotalCents: 0,
      source: { kind: "pdf", sha256: "0".repeat(64) },
      rowCount: rows.length,
      importedAt: 0,
    });
    const ids: Id<"spendRows">[] = [];
    for (const { day, description, cents, kind = "purchase", category = "Dining" } of rows) {
      ids.push(
        await ctx.db.insert("spendRows", {
          userId,
          cardId,
          statementId,
          txnDate: `2026-${day}`,
          description,
          merchantKey: description,
          amountCents: cents,
          kind,
          category,
          excluded: false,
          dismissedFlags: [],
        }),
      );
    }
    return ids;
  });
}

async function userWithCard(t: TestConvex, last4 = "4821") {
  const user = await signedInUser(t);
  const added = await user.as.mutation(api.cards.addCard, { ...UOB, last4 });
  if (!added.ok) throw new Error(added.error);
  return { ...user, cardId: added.id };
}

test("transactions and edits need a session", async () => {
  const t = setup();
  const { userId, cardId } = await userWithCard(t);
  const [id] = await seedRows(t, userId, cardId, [{ day: "12-01", description: "KOPITIAM", cents: 720 }]);
  expect(await t.query(api.statements.transactions, {})).toBeNull();
  expect(await t.query(api.statements.exportTransactions, {})).toBeNull();
  await expect(t.mutation(api.statements.setCategory, { ids: [id], category: "Other" })).rejects.toThrow(
    "Unauthenticated",
  );
  await expect(t.mutation(api.statements.setExcluded, { id, excluded: true })).rejects.toThrow("Unauthenticated");
  await expect(t.mutation(api.statements.dismissFlag, { id, flag: "new_merchant" })).rejects.toThrow("Unauthenticated");
});

test("transactions: 20 per page, newest first, outgoing only, filters, sort and export", async () => {
  const t = setup();
  const { userId, as, cardId } = await userWithCard(t);
  const citi = await as.mutation(api.cards.addCard, {
    issuer: "Citi",
    product: "Rewards",
    last4: "3318",
    label: "Citi Rewards",
  });
  if (!citi.ok) throw new Error(citi.error);
  // 45 November purchases (1.00 .. 45.00); December: two cards, a fee and a payment.
  await seedRows(
    t,
    userId,
    cardId,
    Array.from({ length: 45 }, (_, i) => ({
      day: `11-${String((i % 28) + 1).padStart(2, "0")}`,
      description: `SHOP ${i}`,
      cents: (i + 1) * 100,
    })),
  );
  await seedRows(t, userId, cardId, [
    { day: "12-02", description: "TOAST BOX", cents: 960 },
    { day: "12-03", description: "FOREIGN TXN FEE", cents: 1308, kind: "fee", category: "Fees" },
    { day: "12-04", description: "PAYMENT - THANK YOU", cents: -50000, kind: "payment", category: "Other" },
  ]);
  await seedRows(t, userId, citi.id, [
    { day: "12-05", description: "FAIRPRICE FINEST", cents: 18640, category: "Groceries" },
  ]);

  const page1 = (await as.query(api.statements.transactions, {}))!;
  expect(page1).toMatchObject({
    hasStatements: true,
    months: ["2026-12", "2026-11"],
    total: 48,
    page: 1,
    pageCount: 3,
    pageStart: 0,
  });
  expect(page1.rows).toHaveLength(20);
  expect(page1.rows.slice(0, 3).map((r) => r.description)).toEqual([
    "FAIRPRICE FINEST",
    "FOREIGN TXN FEE",
    "TOAST BOX",
  ]);
  expect(page1.rows.some((r) => r.kind === "payment")).toBe(false);
  expect(page1.shownCents).toBe(45 * 46 * 50 + 960 + 1308 + 18640);
  expect(page1.feesCents).toBe(1308);
  expect(page1.pageCents).toBe(page1.rows.reduce((sum, r) => sum + r.amountCents, 0));
  const page3 = (await as.query(api.statements.transactions, { page: 3 }))!;
  expect(page3).toMatchObject({ page: 3, pageStart: 40 });
  expect(page3.rows).toHaveLength(8);
  expect(await as.query(api.statements.transactions, { page: 99 })).toMatchObject({ page: 3 });
  expect(await as.query(api.statements.transactions, { page: 0 })).toMatchObject({ page: 1 });

  const pick = async (args: FunctionArgs<typeof api.statements.transactions>) =>
    (await as.query(api.statements.transactions, args))!;
  expect((await pick({ month: "2026-12" })).total).toBe(3);
  expect((await pick({ cardId: citi.id })).rows.map((r) => r.card)).toEqual([{ label: "Citi Rewards", last4: "3318" }]);
  expect((await pick({ category: "Fees" })).rows.map((r) => r.description)).toEqual(["FOREIGN TXN FEE"]);
  expect((await pick({ search: "toast" })).rows.map((r) => r.description)).toEqual(["TOAST BOX"]);
  expect((await pick({ search: "S$186.40" })).rows.map((r) => r.description)).toEqual(["FAIRPRICE FINEST"]);
  expect((await pick({ search: "45.00" })).rows.map((r) => r.description)).toEqual(["SHOP 44"]);
  // December: two first purchases (new merchant) and an FX fee.
  expect((await pick({ month: "2026-12", flaggedOnly: true })).total).toBe(3);
  expect((await pick({ month: "2026-12", category: "Dining", search: "zzz" })).total).toBe(0);
  expect((await pick({ sort: "amount_desc" })).rows.slice(0, 2).map((r) => r.amountCents)).toEqual([18640, 4500]);
  expect((await pick({ sort: "amount_asc" })).rows.slice(0, 2).map((r) => r.amountCents)).toEqual([100, 200]);
  expect((await pick({ sort: "date_asc" })).rows[0].txnDate).toBe("2026-11-01");

  expect(await as.query(api.statements.exportTransactions, { month: "2026-11" })).toHaveLength(45);
  expect(await as.query(api.statements.exportTransactions, { cardId, sort: "amount_desc" })).toHaveLength(47);

  // Another user sees none of these rows.
  const other = await signedInUser(t);
  expect(await other.as.query(api.statements.transactions, {})).toMatchObject({
    hasStatements: false,
    total: 0,
    rows: [],
  });
  expect(await other.as.query(api.statements.exportTransactions, { cardId })).toEqual([]);
});

test("transactions by statement: every row of it, with what was imported", async () => {
  const t = setup();
  const { userId, as, cardId } = await userWithCard(t);
  const citi = await as.mutation(api.cards.addCard, {
    issuer: "Citi",
    product: "Rewards",
    last4: "3318",
    label: "Citi Rewards",
  });
  if (!citi.ok) throw new Error(citi.error);
  const importOne = async (
    last4: string,
    issuer: string,
    month: string,
    period: [string, string],
    filename: string,
    rows: [string, string, string, "purchase" | "fee" | "payment" | "refund"][],
    total: string,
  ) => {
    const result = await t.mutation(internal.statements.importStatement, {
      userId,
      payload: {
        card: { issuer, last4 },
        statementMonth: month,
        periodStart: period[0],
        periodEnd: period[1],
        printedTotal: total,
        source: { kind: "pdf", sha256: (last4 + month.replace("-", "")).padEnd(64, "0"), filename },
        rows: rows.map(([txnDate, description, amount, kind]) => ({
          txnDate,
          description,
          amount,
          kind,
          category: "Other" as const,
        })),
      },
    });
    if (!result.ok || result.status !== "imported") throw new Error(JSON.stringify(result));
    return result.statementId;
  };
  const november = await importOne(
    "4821",
    "UOB",
    "2026-11",
    ["2026-10-16", "2026-11-15"],
    "nov.pdf",
    [["2026-11-10", "KOPITIAM", "7.20", "purchase"]],
    "7.20",
  );
  // Spans two calendar months.
  const december = await importOne(
    "4821",
    "UOB",
    "2026-12",
    ["2026-11-16", "2026-12-15"],
    "dec.pdf",
    [
      ["2026-11-20", "TOAST BOX", "9.60", "purchase"],
      ["2026-12-03", "LATE FEE", "13.08", "fee"],
      ["2026-12-04", "PAYMENT - THANK YOU", "-500.00", "payment"],
      ["2026-12-05", "UNIQLO REFUND", "-39.90", "refund"],
    ],
    "-517.22",
  );
  const citiDecember = await importOne(
    "3318",
    "Citi",
    "2026-12",
    ["2026-11-16", "2026-12-15"],
    "citi.pdf",
    [["2026-12-02", "AGODA", "20.00", "purchase"]],
    "20.00",
  );

  const all = (await as.query(api.statements.transactions, {}))!;
  expect(all.statement).toBeNull();
  expect(all.total).toBe(4); // outgoing only
  expect(all.statements).toEqual([
    { id: december, cardId, month: "2026-12" },
    { id: citiDecember, cardId: citi.id, month: "2026-12" },
    { id: november, cardId, month: "2026-11" },
  ]);

  const one = (await as.query(api.statements.transactions, { statementId: december }))!;
  expect(one.rows.map((r) => r.description)).toEqual(["UNIQLO REFUND", "PAYMENT - THANK YOU", "LATE FEE", "TOAST BOX"]);
  expect(one).toMatchObject({ total: 4, shownCents: 2268, feesCents: 1308, pageCents: 2268 });
  // Payments and refunds are excluded without the owner doing anything.
  expect(one.rows.map((r) => r.excluded)).toEqual([true, true, false, false]);
  const details = {
    sourceKind: "pdf",
    filename: "dec.pdf",
    periodStart: "2026-11-16",
    periodEnd: "2026-12-15",
    printedTotalCents: -51722,
    importedTotalCents: -51722,
    chargesCents: 2268,
    rowCount: 4,
  };
  expect(one.statement).toEqual(details);
  expect(await as.query(api.statements.exportTransactions, { statementId: december })).toHaveLength(4);

  // Other filters and exclusions narrow the list and its totals, not the statement's own figures.
  await as.mutation(api.statements.setExcluded, { id: one.rows[3].id, excluded: true });
  expect(await as.query(api.statements.transactions, { statementId: december })).toMatchObject({
    shownCents: 1308,
    statement: details,
  });
  expect(await as.query(api.statements.transactions, { statementId: december, search: "late" })).toMatchObject({
    total: 1,
    statement: details,
  });

  // Another user's statement id gives nothing.
  const other = await signedInUser(t);
  expect(await other.as.query(api.statements.transactions, { statementId: december })).toMatchObject({
    total: 0,
    statements: [],
    statement: null,
  });
  expect(await other.as.query(api.statements.exportTransactions, { statementId: december })).toEqual([]);
});

test("setCategory: one row, bulk, and apply-to-merchant saves the rule and re-categorises that merchant", async () => {
  const t = setup();
  const { userId, as, cardId } = await userWithCard(t);
  const [shopee1, kopi, shopee2, toast] = await seedRows(t, userId, cardId, [
    { day: "11-04", description: "SHOPEE SINGAPORE MP", cents: 6415, category: "Shopping" },
    { day: "11-05", description: "KOPITIAM", cents: 720 },
    { day: "12-04", description: "SHOPEE SINGAPORE MP", cents: 7415, category: "Shopping" },
    { day: "12-06", description: "TOAST BOX", cents: 960 },
  ]);
  const categoryOf = async (id: Id<"spendRows">) => (await t.run((ctx) => ctx.db.get(id)))!.category;
  const rules = async () => (await t.query(internal.statements.listCategories, { userId })).merchantRules;

  expect(await as.mutation(api.statements.setCategory, { ids: [kopi], category: "Groceries" })).toEqual({ updated: 1 });
  expect(await categoryOf(kopi)).toBe("Groceries");
  expect(await rules()).toEqual([]);

  expect(await as.mutation(api.statements.setCategory, { ids: [kopi, toast], category: "Other" })).toEqual({
    updated: 2,
  });
  expect([await categoryOf(kopi), await categoryOf(toast)]).toEqual(["Other", "Other"]);

  expect(
    await as.mutation(api.statements.setCategory, { ids: [shopee2], category: "Groceries", applyToMerchant: true }),
  ).toEqual({ updated: 2 });
  expect([await categoryOf(shopee1), await categoryOf(shopee2), await categoryOf(kopi)]).toEqual([
    "Groceries",
    "Groceries",
    "Other",
  ]);
  expect(await rules()).toEqual([{ merchantKey: "SHOPEE SINGAPORE MP", category: "Groceries" }]);
  // Applying again updates the one rule.
  await as.mutation(api.statements.setCategory, { ids: [shopee1], category: "Shopping", applyToMerchant: true });
  expect(await rules()).toEqual([{ merchantKey: "SHOPEE SINGAPORE MP", category: "Shopping" }]);
  expect(await categoryOf(shopee2)).toBe("Shopping");

  const tooMany = Array.from({ length: 21 }, () => kopi);
  await expect(as.mutation(api.statements.setCategory, { ids: tooMany, category: "Other" })).rejects.toThrow(
    "Select at most one page of rows.",
  );
});

test("exclude drops a row from the totals and the Spending page; dismissed flags are stored and hidden", async () => {
  const t = setup();
  const { userId, as, cardId } = await userWithCard(t);
  const [first] = await seedRows(t, userId, cardId, [
    { day: "12-03", description: "GRAB RIDES", cents: 1840 },
    { day: "12-03", description: "GRAB RIDES", cents: 1840 },
  ]);
  const before = (await as.query(api.statements.transactions, {}))!;
  expect(before).toMatchObject({ shownCents: 3680, flaggedCount: 2 });
  expect(before.rows.map((r) => r.flags)).toEqual([["new_merchant", "possible_duplicate"], ["new_merchant"]]);

  await as.mutation(api.statements.setExcluded, { id: first, excluded: true });
  const after = (await as.query(api.statements.transactions, {}))!;
  expect(after).toMatchObject({ total: 2, shownCents: 1840, pageCents: 1840, flaggedCount: 1 });
  expect(after.rows.find((r) => r.id === first)!.excluded).toBe(true);
  expect((await as.query(api.statements.transactions, { flaggedOnly: true }))!.total).toBe(1);
  expect(await as.query(api.statements.spendingDashboard, {})).toMatchObject({ outgoingCents: 1840 });
  await as.mutation(api.statements.setExcluded, { id: first, excluded: false });
  expect(await as.query(api.statements.spendingDashboard, {})).toMatchObject({ outgoingCents: 3680 });

  const duplicate = before.rows[0].id;
  await as.mutation(api.statements.dismissFlag, { id: duplicate, flag: "possible_duplicate" });
  await as.mutation(api.statements.dismissFlag, { id: duplicate, flag: "possible_duplicate" });
  expect((await t.run((ctx) => ctx.db.get(duplicate)))!.dismissedFlags).toEqual(["possible_duplicate"]);
  expect((await as.query(api.statements.transactions, {}))!.rows[0].flags).toEqual(["new_merchant"]);
});

test("edits refuse another user's rows and change nothing", async () => {
  const t = setup();
  const owner = await userWithCard(t);
  const [id] = await seedRows(t, owner.userId, owner.cardId, [{ day: "12-01", description: "KOPITIAM", cents: 720 }]);
  const intruder = await userWithCard(t, "9054");
  const [own] = await seedRows(t, intruder.userId, intruder.cardId, [
    { day: "12-01", description: "KOPITIAM", cents: 720 },
  ]);

  await expect(
    intruder.as.mutation(api.statements.setCategory, { ids: [own, id], category: "Other", applyToMerchant: true }),
  ).rejects.toThrow("Transaction not found.");
  await expect(intruder.as.mutation(api.statements.setExcluded, { id, excluded: true })).rejects.toThrow(
    "Transaction not found.",
  );
  await expect(intruder.as.mutation(api.statements.dismissFlag, { id, flag: "new_merchant" })).rejects.toThrow(
    "Transaction not found.",
  );
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
    category: "Dining",
    excluded: false,
    dismissedFlags: [],
  });
  expect(await t.run((ctx) => ctx.db.get(own))).toMatchObject({ category: "Dining" });
  expect(await t.run((ctx) => ctx.db.query("merchantRules").collect())).toEqual([]);
  // Applying to a merchant only touches the caller's rows of it.
  await intruder.as.mutation(api.statements.setCategory, { ids: [own], category: "Other", applyToMerchant: true });
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ category: "Dining" });
});
