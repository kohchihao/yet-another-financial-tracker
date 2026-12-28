import type { Doc } from "../_generated/dataModel";

/** Prefix on every raw key, so keys are recognisable in configs and secret scanners. */
export const API_KEY_PREFIX = "yaft_";

/** Number of leading characters stored and shown in the UI to identify a key. */
export const API_KEY_DISPLAY_LENGTH = API_KEY_PREFIX.length + 6;

/** Keys stored before scopes existed have none and count as write keys. */
export function apiKeyScope(key: Pick<Doc<"apiKeys">, "scope">): "read" | "write" {
  return key.scope ?? "write";
}

/** A key is active until it is revoked, which can't be undone. */
export const apiKeyStatus = (key: Pick<Doc<"apiKeys">, "revokedAt">): "active" | "revoked" =>
  key.revokedAt === undefined ? "active" : "revoked";

/** Hex-encoded SHA-256 of the raw key. Only this hash is persisted. */
export async function hashApiKey(rawKey: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawKey));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
