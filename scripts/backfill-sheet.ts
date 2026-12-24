/**
 * One-time backfill of the Google Sheet export into the LOCAL anonymous Convex.
 *
 *   npx vite-node scripts/backfill-sheet.ts -- <path/to/export.csv> [--user <userId>] [--seed-test-cards] [--dry-run] [--report <file.json>]
 *
 * Keep the CSV outside the repo; the script only reads it. Rows are mapped by
 * features/statements/lib/sheet.ts, grouped by Statement Month + card into statements,
 * and each statement goes through statements.importStatement (via
 * `npx convex run`), so it gets the same checks as an MCP import: zod schema,
 * whole cents, sign per kind, period, total, card lookup by issuer + last4
 * (unknown_card otherwise). Each group's source.sha256 is derived from the
 * file, month and card, so a rerun of the same file writes nothing and reports
 * already_imported.
 *
 * --user defaults to the local fake user `verify-statements` (seeded by the
 * verify-statements skill's launch.sh). --seed-test-cards adds the CSV's
 * missing cards for that fake user only (npx convex import, as
 * mcp-statements.cjs does); otherwise unknown cards are reported, not created.
 * Prints no descriptions.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planBackfill, type PlannedStatement } from "../features/statements/lib/sheet";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_EMAIL = "verify-statements@localhost";
const CONVEX = path.join(ROOT, "node_modules", ".bin", "convex");

function fail(message: string): never {
  console.error(`backfill-sheet: ${message}`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const args = { csv: "", user: "", dryRun: false, seedTestCards: false, report: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    else if (a === "--user") args.user = argv[++i] ?? "";
    else if (a === "--report") args.report = argv[++i] ?? "";
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--seed-test-cards") args.seedTestCards = true;
    else if (a.startsWith("--")) fail(`unknown option ${a}`);
    else if (!args.csv) args.csv = a;
    else fail(`unexpected argument ${a}`);
  }
  if (!args.csv)
    fail("usage: backfill-sheet.ts <export.csv> [--user <userId>] [--seed-test-cards] [--dry-run] [--report <file>]");
  return args;
}

// Only the local anonymous deployment: .env.local must name anonymous:<name>
// and nothing may point the CLI elsewhere.
function requireLocalAnonymous() {
  let env = "";
  try {
    env = readFileSync(path.join(ROOT, ".env.local"), "utf8");
  } catch {
    fail(".env.local not found; run the verify-statements launch.sh first");
  }
  const deployment =
    /^CONVEX_DEPLOYMENT=(.*)$/m
      .exec(env)?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, "") ?? "";
  if (!/^anonymous:.+/.test(deployment))
    fail(`.env.local CONVEX_DEPLOYMENT='${deployment}' is not anonymous:<name>. Refusing.`);
  if (process.env.CONVEX_DEPLOY_KEY || /^CONVEX_DEPLOY_KEY=./m.test(env))
    fail("CONVEX_DEPLOY_KEY is set. Unset it. Refusing.");
  if (process.env.CONVEX_DEPLOYMENT && process.env.CONVEX_DEPLOYMENT !== deployment) {
    fail("CONVEX_DEPLOYMENT in the environment differs from .env.local. Refusing.");
  }
  return deployment;
}

function convex(args: string[]): string {
  return execFileSync(CONVEX, args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
function run<T>(fn: string, fnArgs: object): T {
  return JSON.parse(convex(["run", fn, JSON.stringify(fnArgs)])) as T;
}
function inlineQuery<T>(query: string): T {
  return JSON.parse(convex(["run", "--inline-query", query])) as T;
}

type Card = { issuer: string; product: string; last4: string; label: string };
type ImportResult = { ok: boolean; status?: string; error?: string; rowCount?: number; [k: string]: unknown };

const cardKey = (c: { issuer: string; last4: string }) => `${c.issuer} ··${c.last4}`;

function main() {
  const args = parseArgs(process.argv.slice(2));
  const csvPath = path.resolve(args.csv);
  if (!path.relative(ROOT, csvPath).startsWith("..")) fail("the CSV must live outside the repo");
  const deployment = requireLocalAnonymous();

  const plan = planBackfill(readFileSync(csvPath, "utf8"), path.basename(csvPath));

  const users = inlineQuery<{ _id: string; email?: string }[]>(
    'return (await ctx.db.query("users").collect()).map(({ _id, email }) => ({ _id, email }))',
  );
  const testUser = users.find((u) => u.email === TEST_EMAIL);
  const userId = args.user || testUser?._id;
  if (!userId) fail(`no --user given and no local ${TEST_EMAIL} user; run the verify-statements launch.sh first`);
  if (!users.some((u) => u._id === userId)) fail(`user ${userId} not found on the local deployment`);

  const sheetCards = new Map<string, Card>();
  for (const s of plan.statements) {
    sheetCards.set(cardKey(s.payload.card), { ...s.payload.card, product: s.product, label: s.label });
  }
  let known = run<{ cards: Card[] }>("statements:listCards", { userId }).cards;
  let missing = [...sheetCards.values()].filter((c) => !known.some((k) => cardKey(k) === cardKey(c)));
  if (args.seedTestCards && missing.length > 0) {
    if (userId !== testUser?._id) fail("--seed-test-cards only seeds cards for the local verify-statements user");
    const dir = mkdtempSync(path.join(tmpdir(), "backfill-cards-"));
    const file = path.join(dir, "cards.jsonl");
    writeFileSync(
      file,
      missing.map((c, i) => JSON.stringify({ userId, ...c, sortOrder: known.length + i })).join("\n") + "\n",
    );
    convex(["import", "--table", "cards", "--format", "jsonLines", "--append", "--yes", file]);
    rmSync(dir, { recursive: true });
    console.log(
      `seeded ${missing.length} card(s) for ${TEST_EMAIL}: ${missing.map((c) => `${c.label} ··${c.last4}`).join(", ")}`,
    );
    known = run<{ cards: Card[] }>("statements:listCards", { userId }).cards;
    missing = [...sheetCards.values()].filter((c) => !known.some((k) => cardKey(k) === cardKey(c)));
  }

  console.log(`deployment ${deployment}, user ${userId}${args.dryRun ? ", DRY RUN" : ""}`);
  console.log(`file sha256 ${plan.fileSha256}, ${plan.dataRows} data rows, ${plan.statements.length} statement groups`);
  if (missing.length > 0) {
    console.log(
      `unknown cards (not created; add them in Settings > Cards): ${missing.map((c) => `${c.label} ··${c.last4}`).join(", ")}`,
    );
  }

  const results: { statement: PlannedStatement; result: ImportResult }[] = [];
  for (const statement of plan.statements) {
    const result = run<ImportResult>("statements:importStatement", {
      userId,
      payload: statement.payload,
      ...(args.dryRun ? { dryRun: true } : {}),
    });
    results.push({ statement, result });
  }

  // Row counts by outcome.
  const rowsBy = new Map<string, number>();
  const add = (k: string, n: number) => rowsBy.set(k, (rowsBy.get(k) ?? 0) + n);
  for (const { statement, result } of results) {
    const n = statement.payload.rows.length;
    if (result.ok)
      add(
        result.status === "imported"
          ? "loaded"
          : result.status === "dry_run_ok"
            ? "dry_run_ok"
            : `skipped: ${result.status}`,
        n,
      );
    else if (result.error === "statement_exists") add("skipped: statement_exists", n);
    else add(`failed: ${result.error}${"reason" in result ? ` (${result.reason})` : ""}`, n);
  }
  for (const { reason } of plan.skipped) add(`skipped row: ${reason}`, 1);

  console.log("\nper statement (month, card, rows, signed total, derived period -> result):");
  for (const { statement: s, result } of results) {
    const p = s.payload;
    const outcome = result.ok
      ? result.status
      : `${result.error}${"reason" in result ? `/${result.reason}` : ""}${"rows" in result && Array.isArray(result.rows) ? ` (${result.rows.length} rows out of period)` : ""}`;
    console.log(
      `  ${p.statementMonth}  ${s.label.padEnd(18)} ··${p.card.last4}  ${String(p.rows.length).padStart(4)} rows  ${p.printedTotal.padStart(10)}  ${p.periodStart}..${p.periodEnd}  -> ${outcome}`,
    );
  }
  console.log("\ncategory mapping (sheet -> app, rows):");
  for (const [k, v] of Object.entries(plan.categories).sort())
    console.log(`  ${k || "(blank)"} -> ${v.mappedTo} (${v.rows})`);
  console.log("type mapping (sheet -> kind, rows):");
  for (const [k, v] of Object.entries(plan.types).sort())
    console.log(`  ${k || "(blank)"} -> ${v.mappedTo} (${v.rows})`);
  console.log(`  negative Fee rows loaded as refund (fee reversal): ${plan.feeReversals}`);
  console.log("\nrows by outcome:");
  for (const [k, n] of [...rowsBy.entries()].sort()) console.log(`  ${k}: ${n}`);
  const written = results.filter((r) => r.result.ok && r.result.status === "imported");
  console.log(
    `\nwrote ${written.length} statement(s), ${written.reduce((n, r) => n + r.statement.payload.rows.length, 0)} row(s)`,
  );

  if (args.report) {
    const report = {
      deployment,
      userId,
      dryRun: args.dryRun,
      fileSha256: plan.fileSha256,
      dataRows: plan.dataRows,
      unknownCards: missing.map(({ issuer, last4, label }) => ({ issuer, last4, label })),
      rowsByOutcome: Object.fromEntries(rowsBy),
      categories: plan.categories,
      types: plan.types,
      feeReversals: plan.feeReversals,
      skippedRows: plan.skipped,
      statements: results.map(({ statement: s, result }) => ({
        statementMonth: s.payload.statementMonth,
        card: { ...s.payload.card, label: s.label },
        rows: s.payload.rows.length,
        printedTotal: s.payload.printedTotal,
        periodStart: s.payload.periodStart,
        periodEnd: s.payload.periodEnd,
        sha256: s.payload.source.sha256,
        result: result.ok
          ? { ok: true, status: result.status }
          : { ok: false, error: result.error, reason: result.reason },
      })),
    };
    writeFileSync(path.resolve(args.report), JSON.stringify(report, null, 2) + "\n");
  }
}

main();
