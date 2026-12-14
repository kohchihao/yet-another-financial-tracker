import { ConvexError } from "convex/values";

/** A tool result with the data as JSON text and as structured content. */
export function jsonResult(data: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/**
 * Converts Convex errors into an MCP tool error the model can read and act
 * on. Spending errors carry `{ code, message, ...details }` (for example
 * total_mismatch with the gap in cents); they go out as JSON so the agent
 * can branch on `code`. Plain string errors go out as they are.
 */
export function errorResult(error: unknown) {
  let text = "Something went wrong talking to the tracker backend.";
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    text =
      data !== null && typeof data === "object"
        ? JSON.stringify({ error: data }, null, 2)
        : String(data);
  } else {
    console.error("[mcp] tool error", error);
  }
  return {
    isError: true,
    content: [{ type: "text" as const, text }],
  };
}

export function requireApiKey(token: string | undefined): string {
  // withMcpAuth({ required: true }) guarantees this, but keep tools safe on their own.
  if (!token) throw new ConvexError("Missing API key");
  return token;
}
