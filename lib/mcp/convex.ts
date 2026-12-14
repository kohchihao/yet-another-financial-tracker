import { ConvexHttpClient } from "convex/browser";

/** A Convex client for MCP tools. Each tool passes the raw API key to Convex. */
export function getConvex(): ConvexHttpClient {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) throw new Error("NEXT_PUBLIC_CONVEX_URL is not set");
  return new ConvexHttpClient(convexUrl);
}
