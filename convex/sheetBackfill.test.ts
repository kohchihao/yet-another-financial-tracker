/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { planBackfill } from "../features/statements/lib/sheet";
import { FIXTURE } from "../features/statements/lib/sheet.fixture";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

// The backfill script's path through importStatement, with the made-up fixture.
test("sheet backfill: imports what passes, unknown card and long span fail, a rerun writes 0", async () => {
  const t = convexTest(schema, modules);
  const userId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    await ctx.db.insert("cards", {
      userId,
      issuer: "BankA",
      product: "Gold",
      last4: "1111",
      label: "BankA Gold",
      sortOrder: 0,
    });
    await ctx.db.insert("cards", {
      userId,
      issuer: "BankB",
      product: "Max Miles",
      last4: "2222",
      label: "BankB Max Miles",
      sortOrder: 1,
    });
    return userId;
  });
  const plan = planBackfill(FIXTURE, "fixture.csv");
  const runAll = () =>
    Promise.all(
      plan.statements.map((s) => t.mutation(internal.statements.importStatement, { userId, payload: s.payload })),
    );
  const counts = () =>
    t.run(async (ctx) => ({
      statements: (await ctx.db.query("statements").collect()).length,
      rows: (await ctx.db.query("spendRows").collect()).length,
    }));

  const first = await runAll();
  expect(first.map((r) => (r.ok ? r.status : r.error))).toEqual(["imported", "imported", "imported", "unknown_card"]);
  expect(await counts()).toEqual({ statements: 3, rows: 14 });

  // The span check still applies once the card exists.
  await t.run((ctx) =>
    ctx.db.insert("cards", {
      userId,
      issuer: "BankC",
      product: "Classic",
      last4: "3333",
      label: "BankC Classic",
      sortOrder: 2,
    }),
  );
  const second = await runAll();
  expect(second.map((r) => (r.ok ? r.status : r.error))).toEqual([
    "already_imported",
    "already_imported",
    "already_imported",
    "row_out_of_period",
  ]);
  expect(await counts()).toEqual({ statements: 3, rows: 14 });

  // Stored totals equal the sum of the signed sheet rows.
  const totals = await t.run(async (ctx) =>
    Object.fromEntries(
      (await ctx.db.query("statements").collect()).map((s) => [
        `${s.statementMonth}:${s.rowCount}`,
        s.printedTotalCents,
      ]),
    ),
  );
  expect(totals).toEqual({ "2026-03:11": 87525, "2026-03:2": 7160, "2026-04:1": 3000 });

  // An edited export is a different file: the same card-months are statement_exists, nothing written.
  const edited = planBackfill(FIXTURE.replace("PIXEL BAKERY", "PIXEL BAKERY CO"), "fixture.csv");
  const third = await t.mutation(internal.statements.importStatement, {
    userId,
    payload: edited.statements[0].payload,
  });
  expect(third).toMatchObject({ ok: false, error: "statement_exists" });
  expect(await counts()).toEqual({ statements: 3, rows: 14 });
});
