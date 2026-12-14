/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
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

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  return t;
}

async function newUser(t: TestConvex, name = "Sample User"): Promise<Id<"users">> {
  return t.run((ctx) => ctx.db.insert("users", { name }));
}

async function signedIn(t: TestConvex, userId: Id<"users">) {
  const sessionId = await (t as ComponentRunner).runInComponent("auth", (ctx) =>
    ctx.db.insert("sessions", { userId, component: "auth" }),
  );
  return t.withIdentity({ subject: sessionId });
}

async function userWithSession(t: TestConvex, name?: string) {
  const userId = await newUser(t, name);
  return { userId, as: await signedIn(t, userId) };
}

describe("sources", () => {
  test("needs a signed-in user", async () => {
    const t = setup();
    await expect(t.query(api.spending.sources.list, {})).rejects.toThrow("Not signed in");
  });

  test("create, list in order, update", async () => {
    const t = setup();
    const { as } = await userWithSession(t);
    const a = await as.mutation(api.spending.sources.create, {
      name: "  Sample   Card ",
      kind: "credit_card",
      issuer: "Bank A",
      last4: "1234",
      statementDay: 15,
    });
    await as.mutation(api.spending.sources.create, { name: "Cash", kind: "cash", issuer: "Cash" });
    let rows = await as.query(api.spending.sources.list, {});
    expect(rows.map((r) => [r.name, r.order])).toEqual([
      ["Sample Card", 0],
      ["Cash", 1],
    ]);
    await as.mutation(api.spending.sources.update, { id: a, name: "Card A", last4: "9876" });
    rows = await as.query(api.spending.sources.list, {});
    expect(rows[0]).toMatchObject({ name: "Card A", last4: "9876", statementDay: 15 });
  });

  test("rejects a full card number, bad day, bad month and duplicate names", async () => {
    const t = setup();
    const { as } = await userWithSession(t);
    const base = { name: "Card", kind: "credit_card" as const, issuer: "Bank" };
    await expect(
      as.mutation(api.spending.sources.create, { ...base, last4: "4111111111111111" }),
    ).rejects.toThrow("last4");
    await expect(as.mutation(api.spending.sources.create, { ...base, statementDay: 32 })).rejects.toThrow(
      "statementDay",
    );
    await expect(
      as.mutation(api.spending.sources.create, { ...base, activeFromMonth: "2026-13" }),
    ).rejects.toThrow("activeFromMonth");
    await as.mutation(api.spending.sources.create, base);
    await expect(as.mutation(api.spending.sources.create, { ...base, name: "card" })).rejects.toThrow(
      "already exists",
    );
  });

  test("archive hides, unarchive restores, reorder needs every active source", async () => {
    const t = setup();
    const { as } = await userWithSession(t);
    const ids = [];
    for (const name of ["A", "B", "C"]) {
      ids.push(await as.mutation(api.spending.sources.create, { name, kind: "credit_card", issuer: "X" }));
    }
    await as.mutation(api.spending.sources.archive, { id: ids[1] });
    expect((await as.query(api.spending.sources.list, {})).map((r) => r.name)).toEqual(["A", "C"]);
    expect(await as.query(api.spending.sources.list, { includeArchived: true })).toHaveLength(3);

    await expect(as.mutation(api.spending.sources.reorder, { ids: [ids[2]] })).rejects.toThrow(
      "every active item",
    );
    await as.mutation(api.spending.sources.reorder, { ids: [ids[2], ids[0]] });
    const all = await as.query(api.spending.sources.list, { includeArchived: true });
    expect(all.map((r) => r.name)).toEqual(["C", "A", "B"]);

    await as.mutation(api.spending.sources.unarchive, { id: ids[1] });
    expect((await as.query(api.spending.sources.list, {})).map((r) => r.name)).toEqual(["C", "A", "B"]);
  });

  test("one user cannot touch another user's source", async () => {
    const t = setup();
    const owner = await userWithSession(t, "Owner");
    const other = await userWithSession(t, "Other");
    const id = await owner.as.mutation(api.spending.sources.create, {
      name: "Mine",
      kind: "cash",
      issuer: "Cash",
    });
    await expect(other.as.mutation(api.spending.sources.archive, { id })).rejects.toThrow("Not found");
    await expect(other.as.mutation(api.spending.sources.update, { id, name: "Taken" })).rejects.toThrow(
      "Not found",
    );
    expect(await other.as.query(api.spending.sources.list, {})).toEqual([]);
  });
});

describe("categories", () => {
  test("create with default kind and chart colors, rename, reorder", async () => {
    const t = setup();
    const { as } = await userWithSession(t);
    const food = await as.mutation(api.spending.categories.create, { name: "Food" });
    const transport = await as.mutation(api.spending.categories.create, { name: "Transport" });
    await as.mutation(api.spending.categories.create, { name: "Bill payments", kind: "transfer" });
    let rows = await as.query(api.spending.categories.list, {});
    expect(rows.map((r) => [r.name, r.kind, r.color])).toEqual([
      ["Food", "spend", "chart-1"],
      ["Transport", "spend", "chart-2"],
      ["Bill payments", "transfer", "chart-3"],
    ]);
    await as.mutation(api.spending.categories.update, { id: food, name: "Food & drink" });
    await expect(as.mutation(api.spending.categories.update, { id: transport, name: "food & DRINK" })).rejects.toThrow(
      "already exists",
    );
    await as.mutation(api.spending.categories.reorder, { ids: [rows[2]._id, transport, food] });
    rows = await as.query(api.spending.categories.list, {});
    expect(rows.map((r) => r.name)).toEqual(["Bill payments", "Transport", "Food & drink"]);
  });

  test("an unused category archives at once", async () => {
    const t = setup();
    const { as } = await userWithSession(t);
    const id = await as.mutation(api.spending.categories.create, { name: "Unused" });
    expect(await as.mutation(api.spending.categories.archive, { id })).toEqual({
      movedRules: 0,
      rowsPending: false,
    });
    expect(await as.query(api.spending.categories.list, {})).toEqual([]);
  });

  test("a category in use needs a merge target, then rules and rows move", async () => {
    const t = setup();
    const { userId, as } = await userWithSession(t);
    const source = await as.mutation(api.spending.sources.create, {
      name: "Card",
      kind: "credit_card",
      issuer: "Bank",
    });
    const from = await as.mutation(api.spending.categories.create, { name: "Coffee" });
    const to = await as.mutation(api.spending.categories.create, { name: "Food" });

    // 450 rows: more than two batches of 200, to exercise the continuation.
    await t.run(async (ctx) => {
      await ctx.db.insert("merchantRules", {
        userId,
        match: "exact",
        pattern: "SAMPLE COFFEE",
        categoryId: from,
        priority: 0,
        origin: "manual",
        status: "active",
        hits: 0,
        createdAt: Date.now(),
      });
      for (let i = 0; i < 450; i++) {
        await ctx.db.insert("spendingTransactions", {
          userId,
          sourceId: source,
          txnDate: "2026-11-02",
          month: "2026-11",
          description: `SAMPLE COFFEE ${i}`,
          merchantKey: "SAMPLE COFFEE",
          amountCents: 550,
          type: "purchase",
          method: "card",
          categoryId: from,
          categorySource: "rule",
          excluded: false,
          flags: [],
          needsReview: false,
          dedupeKey: `k${i}`,
          createdAt: Date.now(),
        });
      }
    });

    await expect(as.mutation(api.spending.categories.archive, { id: from })).rejects.toThrow("in use");
    await expect(
      as.mutation(api.spending.categories.archive, { id: from, mergeIntoId: from }),
    ).rejects.toThrow("different category");

    const result = await as.mutation(api.spending.categories.archive, { id: from, mergeIntoId: to });
    expect(result).toEqual({ movedRules: 1, rowsPending: true });
    await t.finishAllScheduledFunctions(() => {});

    const counts = await t.run(async (ctx) => {
      const rows = await ctx.db.query("spendingTransactions").take(1000);
      const rules = await ctx.db.query("merchantRules").take(10);
      return {
        to: rows.filter((r) => r.categoryId === to).length,
        from: rows.filter((r) => r.categoryId === from).length,
        ruleCategory: rules[0].categoryId,
      };
    });
    expect(counts).toEqual({ to: 450, from: 0, ruleCategory: to });
    const active = await as.query(api.spending.categories.list, {});
    expect(active.map((r) => r.name)).toEqual(["Food"]);
  });

  test("cannot merge into an archived category", async () => {
    const t = setup();
    const { userId, as } = await userWithSession(t);
    const from = await as.mutation(api.spending.categories.create, { name: "A" });
    const to = await as.mutation(api.spending.categories.create, { name: "B" });
    await as.mutation(api.spending.categories.archive, { id: to });
    await t.run((ctx) =>
      ctx.db.insert("merchantRules", {
        userId,
        match: "exact",
        pattern: "X",
        categoryId: from,
        priority: 0,
        origin: "manual",
        status: "active",
        hits: 0,
        createdAt: 0,
      }),
    );
    await expect(
      as.mutation(api.spending.categories.archive, { id: from, mergeIntoId: to }),
    ).rejects.toThrow("archived category");
  });
});

describe("seed", () => {
  test("creates the 4 cards and the given categories, and is safe to run again", async () => {
    const t = setup();
    const userId = await newUser(t);
    const first = await t.mutation(internal.spending.backfill.seed, {
      categories: [{ name: "Food" }, { name: " Transport " }, { name: "Bill payments", kind: "transfer" }],
    });
    expect(first).toMatchObject({
      userId,
      sourcesCreated: ["UOB PPV", "Citi PremierMiles", "Citi Rewards", "OCBC 365"],
      categoriesCreated: ["Food", "Transport", "Bill payments"],
      skipped: [],
    });
    const second = await t.mutation(internal.spending.backfill.seed, {
      categories: [{ name: "food" }, { name: "Groceries" }],
    });
    expect(second.sourcesCreated).toEqual([]);
    expect(second.categoriesCreated).toEqual(["Groceries"]);
    expect(second.skipped).toHaveLength(5);

    const sources = await t.run((ctx) => ctx.db.query("fundingSources").take(10));
    expect(sources.every((s) => s.kind === "credit_card" && s.last4 === undefined)).toBe(true);
  });

  test("needs exactly one user unless userId is given", async () => {
    const t = setup();
    await expect(t.mutation(internal.spending.backfill.seed, { categories: [] })).rejects.toThrow("none");
    await newUser(t, "One");
    const two = await newUser(t, "Two");
    await expect(t.mutation(internal.spending.backfill.seed, { categories: [] })).rejects.toThrow(
      "more than one",
    );
    const result = await t.mutation(internal.spending.backfill.seed, { userId: two, categories: [] });
    expect(result.userId).toBe(two);
  });
});
