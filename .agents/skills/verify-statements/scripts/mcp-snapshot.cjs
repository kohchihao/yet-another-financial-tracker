/**
 * Snapshot the CSPX MCP tools for before/after comparisons, with the
 * official MCP SDK client as the fake user.
 *
 *   node mcp-snapshot.cjs <outDir> [read|write]
 *
 * Creates a key (with the scope, if given), seeds two fixed trades if the
 * user has none, then writes tools.json, list_transactions.json and
 * get_portfolio_summary.json (valued at a fixed price, so only price.asOf
 * changes between runs). With a scope it also tries add_purchase and writes
 * add_purchase-<scope>.json.
 */
const fs = require("fs");
const path = require("path");
const { ConvexHttpClient } = require("convex/browser");
const { anyApi } = require("convex/server");
const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");

const origin = process.env.VERIFY_CSPX_ORIGIN || "http://localhost:3000";
const [outDir, scope] = process.argv.slice(2);
const SEED = [
  { date: "2026-01-15", priceUSD: 600, units: 1, transactionCostUSD: 1 },
  { date: "2026-06-15", priceUSD: 650.5, units: 2.5, transactionCostUSD: 1.5 },
];

function save(name, value) {
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(value, null, 2) + "\n");
  console.log(`wrote ${path.join(outDir, name)}`);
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
  if (!outDir) throw new Error("usage: mcp-snapshot.cjs <outDir> [read|write]");
  fs.mkdirSync(outDir, { recursive: true });
  const convex = new ConvexHttpClient("http://127.0.0.1:3210");
  convex.setAuth(await accessToken(convex));
  const { key, prefix } = await convex.action(anyApi.apiKeys.createApiKey, {
    name: `snapshot-${scope ?? "default"}`,
    ...(scope ? { scope } : {}),
  });
  console.log(`key prefix ${prefix}${scope ? ` scope ${scope}` : ""}`);

  const client = new Client({ name: "verify-statements-snapshot", version: "0.0.1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  try {
    if (!scope) {
      const before = await call("list_transactions");
      if (before.structuredContent?.summary.count === 0) {
        for (const trade of SEED) {
          const added = await call("add_purchase", trade);
          if (added.isError) throw new Error(`seed: ${JSON.stringify(added.content)}`);
        }
        console.log(`seeded ${SEED.length} trades`);
      }
      save("tools.json", (await client.listTools()).tools);
      save("list_transactions.json", await call("list_transactions"));
      save("get_portfolio_summary.json", await call("get_portfolio_summary", { priceUSD: 700 }));
    } else {
      const added = await call("add_purchase", {
        date: "2026-07-01",
        priceUSD: 660,
        units: 1,
        transactionCostUSD: 1,
        allowDuplicate: true,
      });
      save(`add_purchase-${scope}.json`, added);
      console.log(`add_purchase with ${scope} key: ${added.isError ? "refused" : "ok"}`);
    }
  } finally {
    await client.close();
  }
})().catch((error) => {
  console.error(`FAIL mcp-snapshot: ${error.message}`);
  process.exit(1);
});
