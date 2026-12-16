/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import * as cardsModule from "./cards";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

type TestConvex = ReturnType<typeof convexTest>;
type ComponentRunner = TestConvex & {
  runInComponent: (
    name: string,
    handler: (ctx: { db: { insert: (table: "sessions", doc: { userId: string; component: string }) => Promise<string> } }) => Promise<string>,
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

  expect(await as.mutation(api.cards.addCard, { ...UOB, issuer: " UOB ", last4: " 4821 " })).toMatchObject({ ok: true });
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
  await expect(other.as.mutation(api.cards.renameCard, { id: ids[0], label: "Mine now" })).rejects.toThrow("Card not found.");
  await expect(other.as.mutation(api.cards.moveCard, { id: ids[0], direction: "down" })).rejects.toThrow("Card not found.");
  expect(await as.mutation(api.cards.renameCard, { id: ids[0], label: "" })).toEqual({
    ok: false,
    error: "Label must be 1–40 characters.",
  });
});

test("spendingDashboard: signed out is null; signed in returns the month's figures, chart and rows", async () => {
  const t = setup();
  expect(await t.query(api.statements.spendingDashboard, {})).toBeNull();
  const { userId, as } = await signedInUser(t);
  expect(await as.query(api.statements.spendingDashboard, {})).toMatchObject({ hasStatements: false, rows: [], cardCount: 0 });

  const added = await as.mutation(api.cards.addCard, UOB);
  if (!added.ok) throw new Error(added.error);
  const cardId = added.id;
  await t.run(async (ctx) => {
    const base = { userId, cardId, statementMonth: "", periodStart: "", periodEnd: "", printedTotalCents: 0, source: { kind: "pdf" as const, sha256: "0".repeat(64) }, rowCount: 0, importedAt: 0 };
    const nov = await ctx.db.insert("statements", { ...base, statementMonth: "2026-11" });
    const dec = await ctx.db.insert("statements", { ...base, statementMonth: "2026-12" });
    const row = { userId, cardId, merchantKey: "", category: "Subscriptions" as const, kind: "purchase" as const, excluded: false, dismissedFlags: [] };
    await ctx.db.insert("spendRows", { ...row, statementId: nov, txnDate: "2026-11-10", description: "NETFLIX.COM", merchantKey: "NETFLIX.COM", amountCents: 2398 });
    await ctx.db.insert("spendRows", { ...row, statementId: dec, txnDate: "2026-12-10", description: "NETFLIX.COM", merchantKey: "NETFLIX.COM", amountCents: 2598 });
    await ctx.db.insert("spendRows", { ...row, statementId: dec, txnDate: "2026-12-11", description: "FOREIGN TXN FEE", merchantKey: "FOREIGN TXN FEE", category: "Fees", kind: "fee", amountCents: 1308 });
    await ctx.db.insert("spendRows", { ...row, statementId: dec, txnDate: "2026-12-12", description: "PAYMENT", merchantKey: "PAYMENT", category: "Other", kind: "payment", amountCents: -50000 });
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
  expect(await as.query(api.statements.spendingDashboard, { month: "2026-11" })).toMatchObject({ month: "2026-11", statementsImported: 1, outgoingCents: 2398 });
});
