/**
 * Writes a made-up statement CSV in the Google Sheet layout, for local
 * development, screenshots and tests. Every merchant, amount and card
 * number here is invented. The output is the same on every run.
 *
 *   npx vite-node scripts/sample-spending-csv.ts -- /tmp/sample.csv
 *   npx vite-node scripts/backfill-sheet.ts -- /tmp/sample.csv
 *
 * Statement months are Jan to Nov 2026, so Dec is "missing" in coverage.
 */
import { writeFileSync } from "node:fs";
import { SHEET_HEADERS } from "../convex/lib/spending/sheetCsv";

interface Merchant {
  description: string;
  category: string;
  /** Range in cents. */
  min: number;
  max: number;
  /** Rows per month on average. */
  perMonth: number;
  foreign?: { currency: string; rate: number };
}

const CARDS = [
  { name: "UOB PPV", last4: "4821" },
  { name: "Citi Rewards", last4: "1937" },
  { name: "Citi PremierMiles", last4: "6604" },
  { name: "OCBC 365", last4: "2258" },
] as const;

const MERCHANTS: Merchant[] = [
  { description: "GRAB* A-7QW2E4R SINGAPORE SG", category: "Transport", min: 900, max: 3200, perMonth: 6 },
  { description: "BUS/MRT 81234567 SINGAPORE", category: "Transport", min: 150, max: 450, perMonth: 4 },
  { description: "KOPI CORNER TAMPINES", category: "Food & Dining", min: 450, max: 1600, perMonth: 7 },
  { description: "SAKURA RAMEN HOUSE SINGAPORE", category: "Food & Dining", min: 1800, max: 5200, perMonth: 3 },
  { description: "HAWKER HUB PTE LTD SG", category: "Food & Dining", min: 500, max: 1400, perMonth: 4 },
  { description: "FRESHMART BEDOK SINGAPORE", category: "Groceries", min: 2500, max: 11000, perMonth: 3 },
  { description: "GREENLEAF GROCER SG", category: "Groceries", min: 1200, max: 4500, perMonth: 2 },
  { description: "SHOPZONE MP SINGAPORE", category: "Shopping", min: 1500, max: 9000, perMonth: 2 },
  { description: "NORTHWIND BOOKS SINGAPORE", category: "Shopping", min: 1800, max: 6000, perMonth: 1 },
  { description: "STREAMFLIX.COM 8001234567 NL", category: "Entertainment", min: 1798, max: 1798, perMonth: 1 },
  { description: "CINEPLEX ORCHARD SG", category: "Entertainment", min: 1400, max: 3600, perMonth: 1 },
  { description: "SPARKTEL MOBILE SINGAPORE", category: "Bills & Utilities", min: 3200, max: 3200, perMonth: 1 },
  { description: "CITYPOWER UTILITIES SG", category: "Bills & Utilities", min: 6500, max: 14000, perMonth: 1 },
  { description: "WELLCARE CLINIC SINGAPORE", category: "Health", min: 3500, max: 9500, perMonth: 0.5 },
  { description: "SKYHOP AIR KUALA LUMPUR MY", category: "Travel", min: 9000, max: 32000, perMonth: 0.4, foreign: { currency: "MYR", rate: 3.4 } },
  { description: "HARBOUR VIEW HOTEL TOKYO JP", category: "Travel", min: 25000, max: 60000, perMonth: 0.3, foreign: { currency: "JPY", rate: 0.0089 } },
];

/** Small deterministic PRNG (mulberry32), so the CSV is the same every run. */
function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = prng(20261214);
const pick = <T,>(items: readonly T[]) => items[Math.floor(rand() * items.length)];
const pad = (n: number) => n.toString().padStart(2, "0");
const amount = (cents: number) => (cents / 100).toFixed(2);

function daysIn(month: number): number {
  return new Date(Date.UTC(2026, month, 0)).getUTCDate();
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const lines: string[] = [SHEET_HEADERS.join(",")];

for (let m = 1; m <= 11; m++) {
  const statementMonth = `2026-${pad(m)}`;
  // Seasonal swing so the chart is not flat.
  const season = 1 + 0.25 * Math.sin((m / 12) * 2 * Math.PI);
  for (const merchant of MERCHANTS) {
    const expected = merchant.perMonth * season;
    let count = Math.floor(expected);
    if (rand() < expected - count) count++;
    for (let i = 0; i < count; i++) {
      const card = pick(CARDS);
      // Rows from the last days of the previous month land on this statement.
      const lateFromPrev = m > 1 && rand() < 0.12;
      const txnMonth = lateFromPrev ? m - 1 : m;
      const day = lateFromPrev
        ? daysIn(txnMonth) - Math.floor(rand() * 3)
        : 1 + Math.floor(rand() * (daysIn(txnMonth) - 2));
      const txnDate = `2026-${pad(txnMonth)}-${pad(day)}`;
      const postDay = Math.min(day + 2, daysIn(txnMonth));
      const postDate = `2026-${pad(txnMonth)}-${pad(postDay)}`;
      const cents = merchant.min + Math.floor(rand() * (merchant.max - merchant.min + 1));
      const foreignAmount = merchant.foreign ? (cents / 100 / merchant.foreign.rate).toFixed(2) : "";
      lines.push(
        [
          statementMonth,
          card.name,
          card.last4,
          txnDate,
          postDate,
          merchant.description,
          merchant.category,
          merchant.foreign?.currency ?? "",
          foreignAmount,
          amount(cents),
          "Purchase",
        ].map(csvCell).join(","),
      );
      if (merchant.foreign) {
        const fee = Math.round(cents * 0.0325);
        lines.push(
          [statementMonth, card.name, card.last4, txnDate, postDate, "FOREIGN TXN FEE", merchant.category, "", "", amount(fee), "Fee"]
            .map(csvCell)
            .join(","),
        );
      }
    }
  }
  // One refund every other month, and a bill payment per card each month.
  if (m % 2 === 0) {
    const card = pick(CARDS);
    lines.push(
      [statementMonth, card.name, card.last4, `2026-${pad(m)}-14`, `2026-${pad(m)}-16`, "SHOPZONE MP SINGAPORE", "Shopping", "", "", amount(-(1500 + Math.floor(rand() * 3000))), "Refund"]
        .map(csvCell)
        .join(","),
    );
  }
  for (const card of CARDS) {
    lines.push(
      [statementMonth, card.name, card.last4, `2026-${pad(m)}-05`, `2026-${pad(m)}-05`, "PAYMENT - THANK YOU", "Payment/Credit", "", "", amount(-(30000 + Math.floor(rand() * 90000))), "Payment"]
        .map(csvCell)
        .join(","),
    );
  }
}

const out = process.argv.slice(2).filter((arg) => arg !== "--")[0];
if (!out) {
  console.error("Usage: npx vite-node scripts/sample-spending-csv.ts -- <out.csv>");
  process.exit(1);
}
writeFileSync(out, lines.join("\n") + "\n");
console.log(`Wrote ${lines.length - 1} made-up rows to ${out}`);
