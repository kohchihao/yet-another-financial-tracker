import { expect, test } from "vitest";
import { toCsv } from "./csv";
import { dayLabel, formatForeign, formatSgd, monthLabel, periodLabel } from "./format";

test("formats SGD cents, months, days and foreign amounts", () => {
  expect(formatSgd(421860)).toBe("S$4,218.60");
  expect(formatSgd(-37815)).toBe("−S$378.15");
  expect(formatSgd(0)).toBe("S$0.00");
  expect(monthLabel("2026-12")).toBe("Dec");
  expect(monthLabel("2026-01", true)).toBe("Jan 2026");
  expect(dayLabel("2026-12-09")).toBe("09 Dec");
  expect(periodLabel("2026-11-16", "2026-12-15")).toBe("16 Nov – 15 Dec 2026");
  expect(periodLabel("2025-12-16", "2026-01-15")).toBe("16 Dec 2025 – 15 Jan 2026");
  expect(formatForeign({ currency: "USD", amountMinor: 31200 })).toBe("USD 312.00");
  expect(formatForeign({ currency: "JPY", amountMinor: 4500 })).toBe("JPY 4,500");
});

test("toCsv quotes fields with commas, quotes and line breaks", () => {
  expect(
    toCsv(
      ["a", "b"],
      [
        ["x,y", 'say "hi"'],
        [1, "line\nbreak"],
      ],
    ),
  ).toBe('a,b\r\n"x,y","say ""hi"""\r\n1,"line\nbreak"\r\n');
});
