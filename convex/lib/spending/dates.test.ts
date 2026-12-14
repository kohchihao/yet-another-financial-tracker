import { describe, expect, test } from "vitest";
import { addMonths, isIsoDate, isIsoMonth, monthOf } from "./dates";

describe("dates", () => {
  test("isIsoDate checks the calendar", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("26-01-01")).toBe(false);
  });

  test("isIsoMonth", () => {
    expect(isIsoMonth("2026-12")).toBe(true);
    expect(isIsoMonth("2026-00")).toBe(false);
    expect(isIsoMonth("2026-1")).toBe(false);
  });

  test("monthOf", () => {
    expect(monthOf("2026-11-03")).toBe("2026-11");
    expect(() => monthOf("2026-11-31")).toThrow(/Invalid date/);
  });

  test("addMonths crosses years both ways", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-06", -18)).toBe("2024-12");
    expect(addMonths("2026-06", 0)).toBe("2026-06");
  });
});
