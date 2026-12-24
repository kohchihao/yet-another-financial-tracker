/**
 * MCP check with the official SDK client (@modelcontextprotocol/client, the
 * client half of the installed @modelcontextprotocol/server v2).
 *
 * Signs in as the fake user directly against the local Convex, creates an API
 * key with that session, then connects to /api/mcp, lists tools and calls a
 * read tool. Writes $VERIFY_STATEMENTS_EVIDENCE/mcp.json (key prefix only).
 */
const fs = require("fs");
const path = require("path");
const { ConvexHttpClient } = require("convex/browser");
const { anyApi } = require("convex/server");
const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");

const evidence = process.env.VERIFY_STATEMENTS_EVIDENCE || "/tmp/verify-statements";
const origin = process.env.VERIFY_CSPX_ORIGIN || "http://localhost:3000";
const convexUrl = "http://127.0.0.1:3210";
// Every registered tool (features/mcp/lib/server.ts and features/mcp/lib/statements.ts), sorted.
const EXPECTED_TOOLS = [
  "add_purchase",
  "get_portfolio_summary",
  "get_spending",
  "import_statement",
  "list_cards",
  "list_categories",
  "list_recent_transactions",
  "list_spend_rows",
  "list_statements",
  "list_transactions",
  "replace_statement",
];

(async () => {
  const convex = new ConvexHttpClient(convexUrl);
  const signIn = await convex.mutation(anyApi.auth.signInWithUsernamePassword, {
    username: process.env.TEST_USERNAME,
    password: process.env.TEST_PASSWORD,
  });
  if (signIn.status !== "complete") throw new Error(`sign-in: ${JSON.stringify(signIn)}`);
  convex.setAuth(signIn.tokens.accessToken);
  const { key, prefix } = await convex.action(anyApi.apiKeys.createApiKey, {
    name: "verify-statements",
  });

  const client = new Client({ name: "verify-statements", version: "0.0.1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  try {
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    const call = await client.callTool({ name: "list_transactions", arguments: {} });
    const result = {
      server: client.getServerVersion(),
      keyPrefix: prefix,
      tools,
      listTransactions: { isError: call.isError ?? false, content: call.content },
    };
    fs.writeFileSync(path.join(evidence, "mcp.json"), JSON.stringify(result, null, 2) + "\n");
    const pass =
      JSON.stringify(tools) === JSON.stringify(EXPECTED_TOOLS) && !result.listTransactions.isError;
    console.log(`${pass ? "PASS" : "FAIL"} mcp-sdk-client`);
    console.log(JSON.stringify(result));
    if (!pass) process.exitCode = 1;
  } finally {
    await client.close();
  }
})().catch((error) => {
  console.error(`FAIL mcp-sdk-client: ${error.message}`);
  process.exit(1);
});
