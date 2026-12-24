/**
 * MCP endpoint (Streamable HTTP) for clients that authenticate with a personal
 * API key: `Authorization: Bearer yaft_…`. The server runs as a Convex HTTP
 * action (convex/http.ts); this route only forwards requests to it so the
 * public URL stays /api/mcp.
 */
const convexSiteUrl =
  process.env.NEXT_PUBLIC_CONVEX_SITE_URL ??
  process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/\.convex\.cloud$/, ".convex.site");

const REQUEST_HEADERS = [
  "authorization",
  "content-type",
  "accept",
  "mcp-protocol-version",
  "mcp-session-id",
  "last-event-id",
];
const RESPONSE_HEADERS = ["content-type", "cache-control", "www-authenticate", "mcp-session-id"];

function pick(from: Headers, names: string[]): Headers {
  const headers = new Headers();
  for (const name of names) {
    const value = from.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}

async function forward(request: Request): Promise<Response> {
  if (!convexSiteUrl) return new Response("MCP backend is not configured", { status: 500 });
  const upstream = await fetch(`${convexSiteUrl}/mcp`, {
    method: request.method,
    headers: pick(request.headers, REQUEST_HEADERS),
    body: request.body,
    // Required by Node's fetch to stream a request body.
    duplex: "half",
  } as RequestInit);
  return new Response(upstream.body, {
    status: upstream.status,
    headers: pick(upstream.headers, RESPONSE_HEADERS),
  });
}

export { forward as GET, forward as POST, forward as DELETE };
