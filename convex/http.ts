import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { httpRouter } from "convex/server";
import { registerTrackerTools } from "../features/mcp/lib/server";
import { registerStatementTools } from "../features/mcp/lib/statements";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { API_KEY_PREFIX, hashApiKey } from "./lib/apiKeys";

const http = httpRouter();

/** Same 401 for a missing, malformed, unknown or revoked key. */
function unauthorized() {
  return Response.json(
    { error: "invalid_token", error_description: "No authorization provided" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Bearer error="invalid_token", error_description="No authorization provided"',
      },
    },
  );
}

/**
 * MCP endpoint (Streamable HTTP, stateless). /api/mcp on the Next.js app
 * forwards here. The bearer key is read and hashed here and never becomes a
 * function argument; the tools call internal functions with the key's user.
 */
const mcp = httpAction(async (ctx, request) => {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token?.startsWith(API_KEY_PREFIX)) return unauthorized();
  const key = await ctx.runMutation(internal.apiKeys.authenticate, {
    hashedKey: await hashApiKey(token),
  });
  if (!key) return unauthorized();

  const { userId } = key;
  const canWrite = key.scope === "write";
  const server = new McpServer({ name: "cspx-tracker", version: "0.1.0" });
  registerTrackerTools(server, {
    canWrite,
    addPurchase: (args) => ctx.runMutation(internal.mcp.addPurchase, { userId, ...args }),
    listTransactions: (sinceDate) =>
      ctx.runQuery(internal.mcp.listTransactions, { userId, sinceDate }),
    getPortfolioSummary: () => ctx.runQuery(internal.mcp.getPortfolioSummary, { userId }),
    fetchCspxPrice: () => ctx.runAction(internal.prices.cspxPrice, {}),
  });
  const s = internal.statements;
  registerStatementTools(server, {
    canWrite,
    listCards: () => ctx.runQuery(s.listCards, { userId }),
    listCategories: () => ctx.runQuery(s.listCategories, { userId }),
    importStatement: (args) => ctx.runMutation(s.importStatement, { userId, ...args }),
    replaceStatement: (args) => ctx.runMutation(s.replaceStatement, { userId, ...args }),
    listStatements: (args) => ctx.runQuery(s.listStatements, { userId, ...args }),
    getSpending: (args) => ctx.runQuery(s.getSpending, { userId, ...args }),
    listSpendRows: (args) => ctx.runQuery(s.listSpendRows, { userId, ...args }),
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  return transport.handleRequest(request);
});

for (const method of ["GET", "POST", "DELETE"] as const) {
  http.route({ path: "/mcp", method, handler: mcp });
}

export default http;
