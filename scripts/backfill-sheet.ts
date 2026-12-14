/**
 * One-time backfill of the "Credit Card Transactions" Google Sheet.
 *
 * 1. In the sheet: Transactions tab, File > Download > CSV. Keep the file
 *    out of git (for example in /tmp).
 * 2. Check it without writing anything:
 *      npx vite-node scripts/backfill-sheet.ts -- /tmp/transactions.csv --dry-run
 * 3. Load it into the deployment in .env.local (add --prod for production):
 *      npx vite-node scripts/backfill-sheet.ts -- /tmp/transactions.csv
 * 4. Optional: also export the Monthly Summary tab and compare with it:
 *      ... -- /tmp/transactions.csv --summary /tmp/monthly-summary.csv
 *
 * Safe to run again: existing rows, cards, categories and rules are skipped.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { formatSgd, toCents, isValidAmount } from "../convex/lib/spending/money";
import {
  groupSheetRows,
  parseCsv,
  parseSheetCsv,
  PAYMENT_CREDIT_CATEGORY,
  sheetBatchRow,
  sheetCategories,
  type SheetRow,
} from "../convex/lib/spending/sheetCsv";

const BATCH = 200;
const SPEND_TYPES = new Set(["purchase", "fee", "interest"]);

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const csvPath = args.find((arg) => !arg.startsWith("--") && args[args.indexOf(arg) - 1] !== "--summary");
  const summaryPath = flagValue(args, "--summary");
  const dryRun = args.includes("--dry-run");
  const prod = args.includes("--prod");
  if (!csvPath) {
    console.error("Usage: npx vite-node scripts/backfill-sheet.ts -- <transactions.csv> [--dry-run] [--prod] [--summary <file>]");
    process.exit(1);
  }

  const parsed = parseSheetCsv(readFileSync(csvPath, "utf8"));
  for (const warning of parsed.warnings.slice(0, 20)) console.warn(`Warning line ${warning.line}: ${warning.message}`);
  if (parsed.warnings.length > 20) console.warn(`… and ${parsed.warnings.length - 20} more warnings`);
  if (parsed.errors.length > 0) {
    for (const error of parsed.errors) console.error(`Error line ${error.line}: ${error.message}`);
    console.error(`${parsed.errors.length} rows cannot be read. Nothing was written.`);
    process.exit(1);
  }

  const groups = groupSheetRows(parsed.rows);
  const categories = sheetCategories(parsed.rows);
  console.log(`Read ${parsed.rows.length} rows in ${groups.length} card statements.`);
  console.log(`Categories: ${categories.join(", ")}`);

  if (dryRun) {
    printTable(expectedByStatement(parsed.rows), null);
    console.log("Dry run: nothing was written.");
    return;
  }

  const run = (fn: string, fnArgs: unknown) => convexRun(fn, fnArgs, prod);

  const seeded = run("spending/backfill:seed", {
    categories: categories.map((name) => ({
      name,
      ...(name === PAYMENT_CREDIT_CATEGORY ? { kind: "transfer" } : {}),
    })),
  }) as { sourcesCreated: string[]; categoriesCreated: string[] };
  console.log(`Seed: ${seeded.sourcesCreated.length} cards and ${seeded.categoriesCreated.length} categories created.`);

  let inserted = 0;
  let skipped = 0;
  for (const group of groups) {
    for (let start = 0; start < group.rows.length; start += BATCH) {
      const result = run("spending/backfill:importSheetBatch", {
        card: group.card,
        ...(group.last4 ? { last4: group.last4 } : {}),
        statementMonth: group.statementMonth,
        periodStart: group.periodStart,
        periodEnd: group.periodEnd,
        rows: group.rows.slice(start, start + BATCH).map(sheetBatchRow),
      }) as { inserted: number; skipped: number; reason?: string };
      inserted += result.inserted;
      skipped += result.skipped;
      if (result.reason) console.log(`${group.card} ${group.statementMonth}: skipped (${result.reason}).`);
    }
  }
  console.log(`Rows: ${inserted} imported, ${skipped} already there.`);

  let cursor: string | null = null;
  let carry: unknown = null;
  let rules = 0;
  for (;;) {
    const page = run("spending/backfill:seedRulesPage", {
      paginationOpts: { numItems: 500, cursor },
      carry,
    }) as { isDone: boolean; cursor: string; carry: unknown; created: number };
    rules += page.created;
    if (page.isDone) break;
    cursor = page.cursor;
    carry = page.carry;
  }
  console.log(`Merchant rules: ${rules} created.`);

  const actual = run("spending/backfill:summary", {}) as Array<{
    card: string;
    statementMonth: string;
    rowCount: number;
    spendCents: number;
  }>;
  const mismatches = printTable(expectedByStatement(parsed.rows), actual);
  const summaryDiffs = summaryPath ? compareMonthlySummary(readFileSync(summaryPath, "utf8"), actual) : 0;
  if (mismatches + summaryDiffs > 0) process.exit(2);
}

type Totals = Map<string, { rowCount: number; spendCents: number }>;

function expectedByStatement(rows: SheetRow[]): Totals {
  const totals: Totals = new Map();
  for (const row of rows) {
    const key = `${row.statementMonth} ${row.card}`;
    const entry = totals.get(key) ?? { rowCount: 0, spendCents: 0 };
    entry.rowCount++;
    if (SPEND_TYPES.has(row.type)) entry.spendCents += row.amountCents;
    totals.set(key, entry);
  }
  return totals;
}

/** Prints sheet vs database per statement. Returns the number of mismatches. */
function printTable(
  expected: Totals,
  actual: Array<{ card: string; statementMonth: string; rowCount: number; spendCents: number }> | null,
): number {
  const actualByKey = new Map(actual?.map((row) => [`${row.statementMonth} ${row.card}`, row]) ?? []);
  const keys = [...new Set([...expected.keys(), ...actualByKey.keys()])].sort();
  let mismatches = 0;
  const lines = keys.map((key) => {
    const want = expected.get(key) ?? { rowCount: 0, spendCents: 0 };
    const got = actualByKey.get(key);
    const ok = !actual || (got && got.rowCount === want.rowCount && got.spendCents === want.spendCents);
    if (!ok) mismatches++;
    return {
      statement: key,
      rows: want.rowCount,
      spend: formatSgd(want.spendCents),
      ...(actual
        ? { dbRows: got?.rowCount ?? 0, dbSpend: formatSgd(got?.spendCents ?? 0), check: ok ? "OK" : "DIFF" }
        : {}),
    };
  });
  console.table(lines);
  if (actual) console.log(mismatches === 0 ? "All statements match the sheet." : `${mismatches} statements differ.`);
  return mismatches;
}

/** Compares spend per statement month and card with the Monthly Summary tab. */
function compareMonthlySummary(
  text: string,
  actual: Array<{ card: string; statementMonth: string; spendCents: number }>,
): number {
  const table = parseCsv(text);
  const headerAt = table.findIndex((cells) => cells[0]?.trim() === "Statement Month");
  if (headerAt === -1) {
    console.error('Monthly Summary: no "Statement Month" header row found.');
    return 1;
  }
  const header = table[headerAt].map((cell) => cell.trim());
  const cards = header.slice(1).filter((name) => name !== "" && name !== "Total");
  let diffs = 0;
  for (const cells of table.slice(headerAt + 1)) {
    const month = cells[0]?.trim();
    if (!month || !/^\d{4}-\d{2}$/.test(month)) continue;
    for (const card of cards) {
      const text = (cells[header.indexOf(card)] ?? "").trim();
      if (!isValidAmount(text)) continue;
      const want = toCents(text);
      const got = actual.find((row) => row.statementMonth === month && row.card === card)?.spendCents ?? 0;
      if (want !== got) {
        diffs++;
        console.log(`Monthly Summary ${month} ${card}: sheet ${formatSgd(want)}, database ${formatSgd(got)}`);
      }
    }
  }
  console.log(diffs === 0 ? "Monthly Summary: every month and card matches." : `Monthly Summary: ${diffs} differences.`);
  return diffs;
}

function convexRun(fn: string, fnArgs: unknown, prod: boolean): unknown {
  const output = execFileSync(
    "npx",
    ["convex", "run", fn, JSON.stringify(fnArgs), ...(prod ? ["--prod"] : [])],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(output);
}

function flagValue(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

main();
