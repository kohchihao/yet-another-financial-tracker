import { describe, expect, test } from "vitest";
import { statementSchema } from "./schema";
import {
  derivePeriod,
  formatCents,
  groupSha256,
  mapCategory,
  mapKind,
  parseCardName,
  parseCsv,
  planBackfill,
} from "./sheet";
import { FIXTURE } from "./sheet.fixture";
import { validateStatement } from "./validate";

describe("parsing and mapping", () => {
  test("parseCsv handles quotes, commas and CRLF", () => {
    expect(parseCsv('a,"b, c","d ""q"""\r\n1,2,3\r\n')).toEqual([
      ["a", "b, c", 'd "q"'],
      ["1", "2", "3"],
    ]);
  });

  test("card name: issuer is the first word, product the rest", () => {
    expect(parseCardName("BankB Max Miles")).toEqual({ issuer: "BankB", product: "Max Miles" });
    expect(parseCardName("Solo")).toEqual({ issuer: "Solo", product: "" });
  });

  test("category mapping onto the fixed list; unmapped -> Other", () => {
    expect(mapCategory("Online/Subscriptions")).toBe("Subscriptions");
    expect(mapCategory("Utilities/Telco")).toBe("Bills");
    expect(mapCategory("Insurance")).toBe("Insurance");
    expect(mapCategory("Payment/Credit")).toBe("Other");
    expect(mapCategory("Dining")).toBe("Dining");
    expect(mapCategory("Health")).toBe("Health");
    expect(mapCategory("Pets")).toBe("Other");
    expect(mapCategory("")).toBe("Other");
  });

  test("sign handling: a negative Fee is a refund; other kinds keep their type", () => {
    expect(mapKind("Fee", -2500)).toEqual({ kind: "refund", feeReversal: true });
    expect(mapKind("Fee", 2500)).toEqual({ kind: "fee", feeReversal: false });
    expect(mapKind("Payment", -100)).toEqual({ kind: "payment", feeReversal: false });
    expect(mapKind("Refund", -100)).toEqual({ kind: "refund", feeReversal: false });
    expect(mapKind("Purchase", 0)).toEqual({ kind: "purchase", feeReversal: false });
    expect(mapKind("Purchase", -100)).toEqual({ kind: "purchase", feeReversal: false }); // left for validation to reject
    expect(mapKind("Transfer", 100)).toBeNull();
  });

  test("formatCents", () => {
    expect(formatCents(120450)).toBe("1204.50");
    expect(formatCents(-5)).toBe("-0.05");
    expect(formatCents(0)).toBe("0.00");
  });
});

describe("derivePeriod", () => {
  test("rows all in the month before: periodEnd moves to the 1st of the statement month", () => {
    expect(derivePeriod("2026-03", ["2026-01-28", "2026-02-25"])).toEqual({
      periodStart: "2026-01-28",
      periodEnd: "2026-03-01",
    });
  });
  test("periodStart is capped at 45 days before periodEnd", () => {
    expect(derivePeriod("2026-03", ["2026-01-10", "2026-03-20"])).toEqual({
      periodStart: "2026-02-03",
      periodEnd: "2026-03-20",
    });
  });
  test("a txnDate after the month clamps periodEnd to the last day", () => {
    expect(derivePeriod("2026-02", ["2026-02-10", "2026-03-04"]).periodEnd).toBe("2026-02-28");
  });
});

describe("planBackfill", () => {
  const plan = planBackfill(FIXTURE, "fixture.csv");
  const byKey = new Map(
    plan.statements.map((s) => [`${s.payload.statementMonth} ${s.payload.card.issuer} ${s.payload.card.last4}`, s]),
  );

  test("groups by Statement Month + card and skips invalid rows with a reason", () => {
    expect(plan.dataRows).toBe(17);
    expect([...byKey.keys()]).toEqual([
      "2026-03 BankA 1111",
      "2026-03 BankB 2222",
      "2026-04 BankB 2222",
      "2026-05 BankC 3333",
    ]);
    expect(plan.skipped).toEqual([{ line: 16, reason: "invalid txnDate" }]);
    expect(plan.statements.reduce((n, s) => n + s.payload.rows.length, 0)).toBe(16);
  });

  test("rows carry mapped category, kind, foreign minor units and optional postDate", () => {
    const rows = byKey.get("2026-03 BankA 1111")!.payload.rows;
    expect(rows[1]).toMatchObject({
      description: "LANTERN BOOKS, TOA PAYOH",
      amount: "1204.50",
      postDate: "2026-02-04",
    });
    expect(rows[0]).not.toHaveProperty("postDate");
    expect(rows[2]).toMatchObject({ category: "Subscriptions", foreign: { currency: "USD", amountMinor: 999 } });
    expect(rows[7]).toMatchObject({ kind: "refund", category: "Fees", amount: "-25.00" });
    expect(rows[10]).toMatchObject({ category: "Other" });
    expect(plan.feeReversals).toBe(1);
    expect(plan.categories["Insurance"]).toEqual({ mappedTo: "Insurance", rows: 1 });
    expect(plan.categories["Pets"]).toEqual({ mappedTo: "Other", rows: 1 });
    expect(plan.types["Fee"]).toEqual({ mappedTo: "fee", rows: 2 });
  });

  test("printedTotal is the sum of the signed rows; groups pass validateStatement unless they span too long", () => {
    const a = byKey.get("2026-03 BankA 1111")!.payload;
    // 12.30 + 1204.50 + 13.45 + 45.00 + 88.10 - 500.00 + 25.00 - 25.00 - 8.00 + 0 + 19.90
    expect(a.printedTotal).toBe("875.25");
    expect(a.source.kind).toBe("sheet");
    for (const key of ["2026-03 BankA 1111", "2026-03 BankB 2222", "2026-04 BankB 2222"]) {
      const payload = statementSchema.parse(byKey.get(key)!.payload);
      expect(validateStatement(payload), key).toMatchObject({ ok: true });
    }
    const c = statementSchema.parse(byKey.get("2026-05 BankC 3333")!.payload);
    expect(validateStatement(c)).toMatchObject({ ok: false, error: "row_out_of_period" });
  });

  test("source.sha256 is deterministic per file + month + card and differs between groups", () => {
    const again = planBackfill(FIXTURE, "fixture.csv");
    expect(again.statements.map((s) => s.payload.source.sha256)).toEqual(
      plan.statements.map((s) => s.payload.source.sha256),
    );
    expect(new Set(plan.statements.map((s) => s.payload.source.sha256)).size).toBe(plan.statements.length);
    expect(plan.statements[0].payload.source.sha256).toBe(groupSha256(plan.fileSha256, "2026-03", "BankA", "1111"));
    const edited = planBackfill(FIXTURE.replace("12.30", "12.31"));
    expect(edited.statements[0].payload.source.sha256).not.toBe(plan.statements[0].payload.source.sha256);
  });

  test("a missing column throws", () => {
    expect(() => planBackfill("Statement Month,Card\r\n2026-01,X")).toThrow(/missing/);
  });
});
