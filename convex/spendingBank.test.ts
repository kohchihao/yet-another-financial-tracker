/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { hashApiKey } from "./lib/apiKeys";
import { BANK_RULE_PRIORITY, detectBankMethod, seedBankRules } from "./lib/spending/bank";
import { inferType } from "./lib/spending/importStatement";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const KEY = "yaft_sample-bank-key";

type ComponentRunner = ReturnType<typeof convexTest> & {
  runInComponent: (
    name: string,
    handler: (ctx: { db: { insert: (table: "sessions", doc: { userId: string; component: string }) => Promise<string> } }) => Promise<string>,
  ) => Promise<string>;
};

/** Made-up fixture: one card, two spend categories, a GIRO bill rule, an API key. */
async function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Sample User" });
    await ctx.db.insert("apiKeys", { userId, name: "test", hashedKey: await hashApiKey(KEY), prefix: KEY.slice(0, 11), createdAt: 0 });
    const card = await ctx.db.insert("fundingSources", { userId, name: "Sample Card", kind: "credit_card", issuer: "Sample", last4: "1111", order: 0 });
    const food = await ctx.db.insert("categories", { userId, name: "Food", kind: "spend", order: 0 });
    const bills = await ctx.db.insert("categories", { userId, name: "Bills", kind: "spend", order: 1 });
    await ctx.db.insert("merchantRules", {
      userId, match: "contains", pattern: "SAMPLE POWER", categoryId: bills, priority: 0, origin: "seed", status: "active", hits: 0, createdAt: 0,
    });
    return { userId, card, food, bills };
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

async function addBank(as: Awaited<ReturnType<typeof setup>>["as"]) {
  return as.mutation(api.spending.sources.create, { name: "Sample Bank", kind: "bank_account", issuer: "OCBC", last4: "2468" });
}

/** A made-up month of a bank account: withdrawals positive, deposits negative. */
const NOV_ROWS = [
  { txnDate: "2026-11-03", description: "PAYNOW TRANSFER TO SAMPLE NOODLE HOUSE", amount: "12.40" },
  { txnDate: "2026-11-05", description: "GIRO - SAMPLE POWER UTILITIES", amount: "88.10" },
  { txnDate: "2026-11-10", description: "BILL PAYMENT SAMPLE CARD 4111 1111 1111 1111", amount: "500.00" },
  { txnDate: "2026-11-12", description: "FUNDS TRANSFER TO OWN ACCOUNT 123-456789-001", amount: "1,000.00" },
  { txnDate: "2026-11-14", description: "FAST PAYMENT TO A FRIEND", amount: "20.00" },
  { txnDate: "2026-11-25", description: "SALARY SAMPLE CO PTE LTD", amount: "-4,000.00" },
];

function novStatement(sourceId: Id<"fundingSources">, closingBalance = "7,379.50") {
  return {
    sourceId,
    statementMonth: "2026-11",
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    file: { driveFileId: "sample-bank-nov", fileName: "sample-bank-nov.pdf" },
    // 5,000.00 - 1,620.50 + 4,000.00 = 7,379.50
    totals: { debits: "1,620.50", credits: "4,000.00", openingBalance: "5,000.00", closingBalance },
    rows: NOV_ROWS,
  };
}

describe("bank method and type from the text", () => {
  test("PayNow, GIRO and transfers; PayNow wins over transfer", () => {
    expect(detectBankMethod("PAYNOW TRANSFER TO JANE")).toBe("paynow");
    expect(detectBankMethod("PayNow-FAST to 9xxx")).toBe("paynow");
    expect(detectBankMethod("GIRO - SAMPLE POWER")).toBe("giro");
    expect(detectBankMethod("FUNDS TRANSFER TO OWN ACCOUNT")).toBe("transfer");
    expect(detectBankMethod("FAST PAYMENT TO A FRIEND")).toBe("transfer");
    expect(detectBankMethod("IBG CREDIT")).toBe("transfer");
    expect(detectBankMethod("NETS SAMPLE KOPI")).toBe("other");
    expect(detectBankMethod("TRANSFERWISE")).toBe("other");
  });

  test("bank deposits are income and a bill payment is not spending; cards keep their rules", () => {
    expect(inferType("SALARY SAMPLE CO", -400000, "bank_account")).toBe("income");
    expect(inferType("INTEREST CREDIT", -12, "bank_account")).toBe("income");
    expect(inferType("BILL PAYMENT SAMPLE CARD", 50000, "bank_account")).toBe("bill_payment");
    expect(inferType("PAYNOW TRANSFER TO A SHOP", 1240, "bank_account")).toBe("purchase");
    expect(inferType("PAYNOW RECEIVED FROM A FRIEND", -2500, "bank_account")).toBe("income");
    // Card bills paid from the bank, by text or by issuer + card.
    expect(inferType("CREDIT CARD PAYMENT", 50000, "bank_account")).toBe("bill_payment");
    expect(inferType("PAYMENT TO CITIBANK CARD 1937", 39563, "bank_account")).toBe("bill_payment");
    expect(inferType("UOB VISA PAYMENT", 12000, "bank_account")).toBe("bill_payment");
    // Own-account transfers.
    expect(inferType("FUNDS TRANSFER TO OWN ACCOUNT", 100000, "bank_account")).toBe("own_transfer");
    expect(inferType("FAST TRANSFER TO OWN A/C", 20000, "bank_account")).toBe("own_transfer");
    // A GIRO bill and a transfer to someone else are spending.
    expect(inferType("GIRO - SAMPLE POWER UTILITIES", 9235, "bank_account")).toBe("purchase");
    expect(inferType("FAST PAYMENT TO A FRIEND", 2000, "bank_account")).toBe("purchase");
    expect(inferType("OCBC ATM WITHDRAWAL", 10000, "bank_account")).toBe("purchase");
    expect(inferType("SAMPLE SHOP REFUND", -1000, "credit_card")).toBe("refund");
    expect(inferType("PAYMENT RECEIVED THANK YOU", -50000, "credit_card")).toBe("bill_payment");
  });
});

describe("adding a bank account", () => {
  test("seeds the bill payment and own-transfer rules for that account, in a Transfers category", async () => {
    const { t, as } = await setup();
    const bank = await addBank(as);
    const { rules, categories } = await t.run(async (ctx) => ({
      rules: await ctx.db.query("merchantRules").collect(),
      categories: await ctx.db.query("categories").collect(),
    }));
    const transfers = categories.find((c) => c.name === "Transfers");
    expect(transfers).toMatchObject({ kind: "transfer" });
    const seeded = rules.filter((r) => r.sourceId === bank);
    expect(seeded.map((r) => [r.match, r.pattern, r.setType, r.setExcluded])).toEqual([
      ["contains", "BILL PAYMENT", "bill_payment", true],
      ["contains", "OWN ACCOUNT", "own_transfer", true],
    ]);
    for (const rule of seeded) {
      expect(rule).toMatchObject({ status: "active", origin: "seed", priority: BANK_RULE_PRIORITY, categoryId: transfers!._id });
    }
  });

  test("a card seeds nothing; seeding again adds nothing; an existing transfer category is reused", async () => {
    const { t, as, userId } = await setup();
    const paymentCredit = await t.run((ctx) =>
      ctx.db.insert("categories", { userId, name: "Payment/Credit", kind: "transfer", order: 2 }),
    );
    await as.mutation(api.spending.sources.create, { name: "Another Card", kind: "credit_card", issuer: "Sample", last4: "2222" });
    expect(await t.run((ctx) => ctx.db.query("merchantRules").collect())).toHaveLength(1);

    const bank = await addBank(as);
    const again = await t.run(async (ctx) => seedBankRules(ctx, userId, { _id: bank, kind: "bank_account" }));
    expect(again).toEqual([]);
    const { rules, categories } = await t.run(async (ctx) => ({
      rules: await ctx.db.query("merchantRules").collect(),
      categories: await ctx.db.query("categories").collect(),
    }));
    expect(rules.filter((r) => r.sourceId === bank)).toHaveLength(2);
    expect(rules.filter((r) => r.sourceId === bank).every((r) => r.categoryId === paymentCredit)).toBe(true);
    expect(categories.some((c) => c.name === "Transfers")).toBe(false);
  });

  test("only the last 4 digits are accepted", async () => {
    const { as } = await setup();
    expect(
      await errorOf(as.mutation(api.spending.sources.create, { name: "Bank", kind: "bank_account", issuer: "OCBC", last4: "123456789012" })),
    ).toContain("last4 must be exactly 4 digits");
  });
});

describe("importing a bank statement", () => {
  test("methods from the text, exclusions by the seeded rules, income excluded; only real spending counts", async () => {
    const { t, as, bills } = await setup();
    const bank = await addBank(as);
    const result = await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input: novStatement(bank) });
    expect(result).toMatchObject({ status: "imported", rowCount: 6, debitsCents: 162050, creditsCents: 400000 });

    const rows = await t.run(async (ctx) => {
      const all = await ctx.db.query("spendingTransactions").collect();
      return Object.fromEntries(all.map((row) => [row.description.split(" ")[0], row]));
    });
    expect(rows.PAYNOW).toMatchObject({ method: "paynow", type: "purchase", excluded: false });
    expect(rows.GIRO).toMatchObject({ method: "giro", type: "purchase", excluded: false, categoryId: bills, categorySource: "rule" });
    expect(rows.BILL).toMatchObject({ method: "other", type: "bill_payment", excluded: true, categorySource: "rule" });
    expect(rows.BILL.description).toBe("BILL PAYMENT SAMPLE CARD ••1111");
    expect(rows.FUNDS).toMatchObject({ method: "transfer", type: "own_transfer", excluded: true, categorySource: "rule" });
    expect(rows.FAST).toMatchObject({ method: "transfer", type: "purchase", excluded: false });
    expect(rows.SALARY).toMatchObject({ method: "other", type: "income", excluded: true, amountCents: -400000 });
    // Excluded rows never get new_merchant; PayNow to a person does, the first time.
    expect(rows.BILL.flags).not.toContain("new_merchant");
    expect(rows.FAST.flags).toContain("new_merchant");

    const summary = await t.query(api.spending.mcp.getSpendingSummary, { apiKey: KEY, month: "2026-11" });
    // 12.40 + 88.10 + 20.00: the bill payment, the own transfer and the salary do not count.
    expect(summary.spendCents).toBe(12050);
  });

  test("with no seeded rules the text alone keeps card bills, own transfers and income out of spending; rules and agent types still win", async () => {
    const { t, userId, bills } = await setup();
    // Inserted directly, so no exclusion rules are seeded.
    const bank = await t.run((ctx) =>
      ctx.db.insert("fundingSources", { userId, name: "Bare Bank", kind: "bank_account", issuer: "OCBC", last4: "1357", order: 5 }),
    );
    await t.run((ctx) =>
      ctx.db.insert("merchantRules", {
        userId, match: "exact", pattern: "UOB VISA PAYMENT", sourceId: bank, categoryId: bills, setType: "purchase",
        priority: 0, origin: "manual", status: "active", hits: 0, createdAt: 0,
      }),
    );
    const rows = [
      { txnDate: "2026-11-02", description: "PAYMENT TO CITIBANK CARD 1937", amount: "300.00" },
      { txnDate: "2026-11-03", description: "FAST TRANSFER TO OWN A/C", amount: "200.00" },
      { txnDate: "2026-11-04", description: "UOB VISA PAYMENT", amount: "50.00" },
      { txnDate: "2026-11-05", description: "SAMPLE CAFE", amount: "8.00", type: "own_transfer" as const },
      { txnDate: "2026-11-06", description: "SAMPLE BAKERY", amount: "6.00" },
      { txnDate: "2026-11-25", description: "PAYNOW RECEIVED FROM A FRIEND", amount: "-25.00" },
    ];
    await t.mutation(api.spending.mcp.importStatement, {
      apiKey: KEY,
      input: {
        sourceId: bank, statementMonth: "2026-11", periodEnd: "2026-11-30",
        file: { driveFileId: "sample-bare-bank-nov", fileName: "sample-bare-bank-nov.pdf" },
        totals: { debits: "564.00", credits: "25.00" },
        rows,
      },
    });
    const byText = await t.run(async (ctx) =>
      Object.fromEntries((await ctx.db.query("spendingTransactions").collect()).map((row) => [row.description, row])),
    );
    expect(byText["PAYMENT TO CITIBANK CARD 1937"]).toMatchObject({ type: "bill_payment", excluded: true });
    expect(byText["FAST TRANSFER TO OWN A/C"]).toMatchObject({ type: "own_transfer", excluded: true });
    expect(byText["UOB VISA PAYMENT"]).toMatchObject({ type: "purchase", excluded: false, categorySource: "rule" });
    expect(byText["SAMPLE CAFE"]).toMatchObject({ type: "own_transfer", excluded: true });
    expect(byText["SAMPLE BAKERY"]).toMatchObject({ type: "purchase", excluded: false });
    expect(byText["PAYNOW RECEIVED FROM A FRIEND"]).toMatchObject({ type: "income", excluded: true });
    const summary = await t.query(api.spending.mcp.getSpendingSummary, { apiKey: KEY, month: "2026-11" });
    expect(summary.spendCents).toBe(5600);
  });

  test("a row given a method keeps it", async () => {
    const { t, as } = await setup();
    const bank = await addBank(as);
    const input = {
      ...novStatement(bank),
      rows: NOV_ROWS.map((row, index) => (index === 0 ? { ...row, method: "other" as const } : row)),
    };
    await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input });
    const row = await t.run(async (ctx) =>
      (await ctx.db.query("spendingTransactions").collect()).find((r) => r.description.startsWith("PAYNOW")),
    );
    expect(row?.method).toBe("other");
  });

  test("the balance check runs the bank way round: opening - withdrawals + deposits", async () => {
    const { t, as } = await setup();
    const bank = await addBank(as);
    const data = await errorOf(t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input: novStatement(bank, "7,379.60") }));
    expect(data).toMatchObject({ code: "total_mismatch", side: "balance", expectedCents: 737960, gotCents: 737950 });
    expect(await t.run((ctx) => ctx.db.query("spendingTransactions").collect())).toHaveLength(0);
  });

  test("a manual PayNow added before the statement is flagged against the bank row", async () => {
    const { t, as } = await setup();
    const bank = await addBank(as);
    const manual = await as.mutation(api.spending.expenses.add, {
      txnDate: "2026-11-03", description: "Noodles with friends", amount: "12.40", sourceId: bank,
    });
    await t.mutation(api.spending.mcp.importStatement, { apiKey: KEY, input: novStatement(bank) });
    const rows = await t.run((ctx) => ctx.db.query("spendingTransactions").collect());
    const ours = rows.find((r) => r._id === manual.id);
    const theirs = rows.find((r) => r.description.startsWith("PAYNOW"));
    expect(ours).toMatchObject({ method: "other", flags: expect.arrayContaining(["possible_duplicate"]) });
    expect(theirs?.flags).toContain("possible_duplicate");
  });
});
