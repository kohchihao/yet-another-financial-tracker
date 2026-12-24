/**
 * Drive the statement MCP tools end to end with the official MCP SDK client,
 * as the fake user, against the local deployment.
 *
 *   node mcp-statements.cjs <outDir>
 *
 * Seeds the card UOB ··4821 for the fake user with `npx convex import` if it
 * has none, imports a statement for the latest card-month not yet imported,
 * re-imports it, tries an unknown card, replaces it with corrected rows, and
 * checks read keys are refused by the write tools. Writes one JSON file per
 * step and prints a PASS/FAIL line per check.
 */
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ConvexHttpClient } = require("convex/browser");
const { anyApi } = require("convex/server");
const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");

const origin = process.env.VERIFY_CSPX_ORIGIN || "http://localhost:3000";
const outDir = process.argv[2];
const CARD = { issuer: "UOB", last4: "4821" };
let fail = 0;
let step = 0;

function save(name, value) {
  const file = path.join(outDir, `${String(++step).padStart(2, "0")}-${name}.json`);
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
  return value;
}

function check(name, ok, detail) {
  if (!ok) fail = 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` ${JSON.stringify(detail)}` : ""}`);
}

const cents = (amount) => Math.round(Number(amount) * 100);
const money = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;

function statement(month, sha256, rows) {
  const [y, m] = month.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 16)).toISOString().slice(0, 10);
  return {
    card: CARD,
    statementMonth: month,
    periodStart: prev,
    periodEnd: `${month}-15`,
    printedTotal: money(rows.reduce((sum, r) => sum + cents(r.amount), 0)),
    source: { kind: "pdf", sha256, filename: `uob-${month}.pdf` },
    rows: rows.map(({ day, ...row }) => ({ ...row, txnDate: `${month}-${day}` })),
  };
}

async function connect(key) {
  const client = new Client({ name: "verify-statements-statements", version: "0.0.1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  return async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { isError: result.isError ?? false, ...(result.structuredContent ?? { text: result.content?.[0]?.text }) };
  };
}

/** The session drive-ui.cjs all passes on, or a new sign-in (rate limited: 5, then 1 a minute). */
async function accessToken(convex) {
  if (process.env.TEST_ACCESS_TOKEN) return process.env.TEST_ACCESS_TOKEN;
  const signIn = await convex.mutation(anyApi.auth.signInWithUsernamePassword, {
    username: process.env.TEST_USERNAME,
    password: process.env.TEST_PASSWORD,
  });
  if (signIn.status !== "complete") throw new Error(`sign-in: ${JSON.stringify(signIn)}`);
  return signIn.tokens.accessToken;
}

(async () => {
  if (!outDir) throw new Error("usage: mcp-statements.cjs <outDir>");
  fs.mkdirSync(outDir, { recursive: true });
  const convex = new ConvexHttpClient("http://127.0.0.1:3210");
  convex.setAuth(await accessToken(convex));
  const writeKey = (await convex.action(anyApi.apiKeys.createApiKey, { name: "statements-write", scope: "write" })).key;
  const readKey = (await convex.action(anyApi.apiKeys.createApiKey, { name: "statements-read", scope: "read" })).key;
  const call = await connect(writeKey);
  const callRead = await connect(readKey);

  let cards = await call("list_cards");
  if (!cards.cards.some((c) => c.last4 === CARD.last4)) {
    const file = path.join(os.tmpdir(), `verify-statements-card-${process.pid}.jsonl`);
    fs.writeFileSync(file, JSON.stringify({ userId: (await convex.query(anyApi.users.viewer))._id, ...CARD, product: "PPV", label: "UOB PPV", sortOrder: 0 }) + "\n");
    execFileSync("npx", ["convex", "import", "--table", "cards", "--format", "jsonLines", "--append", "--yes", file], { stdio: "ignore" });
    fs.rmSync(file);
    console.log("seeded card UOB ··4821 with npx convex import");
    cards = await call("list_cards");
  }
  save("list_cards", cards);
  check("list_cards", cards.cards.some((c) => c.last4 === CARD.last4), cards.cards);
  const categories = save("list_categories", await call("list_categories"));
  check("list_categories", categories.categories?.length === 12, { categories: categories.categories?.length, merchantRules: categories.merchantRules?.length });

  const statements = save("list_statements-before", await call("list_statements"));
  const uob = statements.cards.find((c) => c.last4 === CARD.last4);
  const month = [...uob.months].reverse().find((m) => m.status === "missing")?.month;
  if (!month) throw new Error("no missing UOB month in the last 12 months to import");
  console.log(`importing UOB ${month}`);

  const sha = crypto.randomBytes(32).toString("hex");
  const rows = [
    { day: "03", description: "SHOPEE SINGAPORE MP", amount: "64.15", kind: "purchase", category: "Shopping" },
    { day: "07", description: "KAIZEN STUDIOS PTE LTD", amount: "148.00", kind: "purchase", category: "Shopping" },
    { day: "08", description: "UNIQLO ION · REFUND", amount: "-39.90", kind: "refund", category: "Shopping" },
    { day: "12", description: "GRAB* RIDES SINGAPORE", amount: "18.40", kind: "purchase", category: "Transport" },
  ];
  const payload = statement(month, sha, rows);

  const dry = save("import-dry-run", await call("import_statement", { ...payload, dryRun: true }));
  check("import_statement dryRun -> dry_run_ok", dry.status === "dry_run_ok", dry);
  const imported = save("import", await call("import_statement", payload));
  check("import_statement -> imported", imported.status === "imported", imported);

  const rowsBefore = save("list_spend_rows-before", await call("list_spend_rows", { month, card: CARD }));
  const again = save("re-import", await call("import_statement", payload));
  const rowsAgain = await call("list_spend_rows", { month, card: CARD });
  check("re-import same sha256 -> already_imported, row count unchanged",
    again.status === "already_imported" && again.statementId === imported.statementId && rowsAgain.total === rowsBefore.total,
    { status: again.status, rowsBefore: rowsBefore.total, rowsAfter: rowsAgain.total });

  const unknown = save("import-unknown-card", await call("import_statement", {
    ...payload,
    card: { issuer: "Citi", last4: "9999" },
    source: { kind: "pdf", sha256: crypto.randomBytes(32).toString("hex"), filename: "other.pdf" },
  }));
  check("unknown card -> unknown_card with known cards", unknown.error === "unknown_card" && unknown.isError, unknown);

  const spendingBefore = save("get_spending-before", await call("get_spending", { month }));
  // Corrected: the refund was 49.90, and a missed fee line.
  const corrected = statement(month, sha, [
    ...rows.slice(0, 2),
    { ...rows[2], amount: "-49.90" },
    rows[3],
    { day: "14", description: "FOREIGN TXN FEE", amount: "2.35", kind: "fee", category: "Fees" },
  ]);
  const replaced = save("replace", await call("replace_statement", { ...corrected, statementId: imported.statementId }));
  check("replace_statement -> replaced, same id",
    replaced.status === "replaced" && replaced.statementId === imported.statementId, replaced);
  const rowsAfter = save("list_spend_rows-after", await call("list_spend_rows", { month, card: CARD }));
  const spendingAfter = save("get_spending-after", await call("get_spending", { month }));
  // Another statement can have rows dated in this month, so look at this one's only.
  const own = (list) => list.rows.filter((r) => r.statementId === imported.statementId).map((r) => r.id);
  const [oldIds, newIds] = [own(rowsBefore), own(rowsAfter)];
  check("old rows gone, new rows in", oldIds.length === 4 && newIds.length === 5 && !newIds.some((id) => oldIds.includes(id)),
    { before: oldIds.length, after: newIds.length });
  check("totals change", spendingAfter.outgoingCents !== spendingBefore.outgoingCents,
    { outgoingBefore: spendingBefore.outgoingCents, outgoingAfter: spendingAfter.outgoingCents, feesBefore: spendingBefore.feesCents, feesAfter: spendingAfter.feesCents, flaggedBefore: spendingBefore.flaggedCount, flaggedAfter: spendingAfter.flaggedCount });

  for (const tool of ["import_statement", "replace_statement"]) {
    const refused = save(`read-key-${tool}`, await callRead(tool, { ...corrected, source: { kind: "pdf", sha256: crypto.randomBytes(32).toString("hex"), filename: "other.pdf" } }));
    check(`read key ${tool} -> refused`, refused.isError && /read-only/.test(refused.text), refused.text);
  }
  const readCards = save("read-key-list_cards", await callRead("list_cards"));
  check("read key list_cards works", !readCards.isError && readCards.cards.length > 0);
  save("list_statements-after", await call("list_statements"));
})()
  .catch((error) => {
    console.error(`FAIL mcp-statements: ${error.message}`);
    fail = 1;
  })
  .finally(() => process.exit(fail));
