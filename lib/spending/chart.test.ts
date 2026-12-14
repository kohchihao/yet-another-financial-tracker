import { describe, expect, it } from "vitest";
import { buildChartSeries, OTHER_KEY, topCategoryKeys, type MonthTotalsInput } from "./chart";
import { currentMonthSgt, dayLabel, monthLabel, monthRange, parseMonthParam, pickerMonths } from "./month";

const months: MonthTotalsInput[] = [
  {
    month: "2026-10",
    totalCents: 10000,
    categories: [
      { categoryId: "food", cents: 6000, count: 3 },
      { categoryId: "travel", cents: 3000, count: 1 },
      { categoryId: null, cents: 1000, count: 1 },
    ],
  },
  {
    month: "2026-11",
    totalCents: 8000,
    categories: [
      { categoryId: "travel", cents: 9000, count: 1 },
      { categoryId: "shopping", cents: -500, count: 1 },
      { categoryId: "books", cents: 500, count: 1 },
    ],
  },
];
const names = new Map([
  ["food", "Food"],
  ["travel", "Travel"],
  ["shopping", "Shopping"],
  ["books", "Books"],
]);

describe("topCategoryKeys", () => {
  it("ranks by spend over the whole range and drops net refunds", () => {
    expect(topCategoryKeys(months)).toEqual(["travel", "food", "none", "books"]);
    expect(topCategoryKeys(months, 2)).toEqual(["travel", "food"]);
  });
});

describe("buildChartSeries", () => {
  it("keeps one slot per category for every month", () => {
    const { series, rows, slots } = buildChartSeries(months, names, 2);
    expect(series.map((s) => s.label)).toEqual(["Travel", "Food", "Other"]);
    expect(series[0].color).toBe("var(--spend-1)");
    expect(series[2].color).toBe("var(--spend-other)");
    expect(slots.get("food")).toBe(1);
    expect(rows[0]).toEqual({ month: "2026-10", travel: 30, food: 60, [OTHER_KEY]: 10 });
    // Shopping nets -5 and books +5: Other is 0, never negative.
    expect(rows[1]).toEqual({ month: "2026-11", travel: 90, food: 0, [OTHER_KEY]: 0 });
  });

  it("names the uncategorised series and skips Other when nothing folds", () => {
    const { series } = buildChartSeries(months.slice(0, 1), names);
    expect(series.map((s) => s.label)).toEqual(["Food", "Travel", "Uncategorised"]);
  });

  it("plots a net-negative month as zero", () => {
    const { rows } = buildChartSeries(
      [{ month: "2026-01", totalCents: -100, categories: [{ categoryId: "food", cents: -100, count: 1 }] }],
      names,
    );
    expect(rows[0]).toEqual({ month: "2026-01", [OTHER_KEY]: 0 });
  });
});

describe("month helpers", () => {
  it("uses Singapore time for the current month", () => {
    expect(currentMonthSgt(new Date("2026-11-30T16:30:00Z"))).toBe("2026-12");
    expect(currentMonthSgt(new Date("2026-11-30T15:59:00Z"))).toBe("2026-11");
  });

  it("accepts only a valid ?month=", () => {
    expect(parseMonthParam("2026-03", "2026-12")).toBe("2026-03");
    expect(parseMonthParam("2026-13", "2026-12")).toBe("2026-12");
    expect(parseMonthParam(["2026-04", "x"], "2026-12")).toBe("2026-04");
    expect(parseMonthParam(undefined, "2026-12")).toBe("2026-12");
  });

  it("labels months and dates", () => {
    expect(monthLabel("2026-11")).toBe("Nov 2026");
    expect(dayLabel("2026-11-03")).toBe("3 Nov");
  });

  it("builds ranges across a year end", () => {
    expect(monthRange("2026-03", 6)).toEqual({ fromMonth: "2025-10", toMonth: "2026-03" });
    expect(pickerMonths("2026-02", 3)).toEqual(["2026-02", "2026-01", "2025-12"]);
  });
});
