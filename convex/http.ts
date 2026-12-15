import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { httpRouter } from "convex/server";
import { registerTrackerTools } from "../lib/mcp/server";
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
  const server = new McpServer({ name: "cspx-tracker", version: "0.1.0" });
  registerTrackerTools(server, {
    canWrite: key.scope === "write",
    addPurchase: (args) => ctx.runMutation(internal.mcp.addPurchase, { userId, ...args }),
    listTransactions: (sinceDate) =>
      ctx.runQuery(internal.mcp.listTransactions, { userId, sinceDate }),
    getPortfolioSummary: () => ctx.runQuery(internal.mcp.getPortfolioSummary, { userId }),
    fetchCspxPrice: () => ctx.runAction(internal.prices.cspxPrice, {}),
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  return transport.handleRequest(request);
});

for (const method of ["GET", "POST", "DELETE"] as const) {
  http.route({ path: "/mcp", method, handler: mcp });
}

export default http;
