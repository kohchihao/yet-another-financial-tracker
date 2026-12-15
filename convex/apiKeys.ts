import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  action,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  API_KEY_DISPLAY_LENGTH,
  API_KEY_PREFIX,
  apiKeyScope,
  hashApiKey,
} from "./lib/apiKeys";

/** Only refresh `lastUsedAt` once per minute to avoid a write on every MCP request. */
const LAST_USED_WRITE_INTERVAL_MS = 60_000;

const vScope = v.union(v.literal("read"), v.literal("write"));

/**
 * Creates a new API key for the signed-in user and returns the raw key.
 *
 * Runs as an action because randomness inside queries/mutations is
 * deterministic in Convex; `crypto.getRandomValues` in an action is not.
 * The raw key is returned exactly once — only its hash is stored.
 */
export const createApiKey = action({
  args: { name: v.string(), scope: v.optional(vScope) },
  handler: async (ctx, args): Promise<{ key: string; prefix: string }> => {
    // auth 2.0.0 types runQuery from convex 1.48; 1.50's action runQuery differs. Documented as supported in actions. Remove when @convex-dev/auth fixes the type.
    const userId = await getAuthUserId(
      ctx as unknown as Parameters<typeof getAuthUserId>[0],
    );
    if (!userId) throw new Error("Unauthenticated");

    const name = args.name.trim();
    if (name.length === 0 || name.length > 64) {
      throw new Error("Key name must be 1–64 characters.");
    }

    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const body = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const key = `${API_KEY_PREFIX}${body}`;
    const prefix = key.slice(0, API_KEY_DISPLAY_LENGTH);

    await ctx.runMutation(internal.apiKeys.storeApiKey, {
      name,
      prefix,
      hashedKey: await hashApiKey(key),
      scope: args.scope ?? "write",
    });
    return { key, prefix };
  },
});

/** Persists a hashed key for the calling user. Called only from `createApiKey`. */
export const storeApiKey = internalMutation({
  args: { name: v.string(), prefix: v.string(), hashedKey: v.string(), scope: vScope },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Unauthenticated");
    await ctx.db.insert("apiKeys", {
      userId,
      name: args.name,
      prefix: args.prefix,
      hashedKey: args.hashedKey,
      scope: args.scope,
      createdAt: Date.now(),
    });
    return null;
  },
});

/** Lists the signed-in user's keys (never including the hash). */
export const listApiKeys = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const keys = await ctx.db
      .query("apiKeys")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(100);
    return keys.map((k) => ({
      _id: k._id,
      name: k.name,
      prefix: k.prefix,
      scope: apiKeyScope(k),
      createdAt: k.createdAt,
      lastUsedAt: k.lastUsedAt ?? null,
      revokedAt: k.revokedAt ?? null,
    }));
  },
});

/** Revokes one of the signed-in user's keys. Revoked keys stop working immediately. */
export const revokeApiKey = mutation({
  args: { id: v.id("apiKeys") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Unauthenticated");
    const key = await ctx.db.get(args.id);
    if (!key || key.userId !== userId) throw new Error("API key not found");
    if (key.revokedAt === undefined) {
      await ctx.db.patch(args.id, { revokedAt: Date.now() });
    }
    return null;
  },
});

/**
 * Resolves the hash of a bearer key for the MCP HTTP action (convex/http.ts)
 * and records its use. Internal: the raw key never leaves the HTTP action.
 * Returns `null` for unknown and revoked keys alike.
 */
export const authenticate = internalMutation({
  args: { hashedKey: v.string() },
  handler: async (ctx, args) => {
    const key = await ctx.db
      .query("apiKeys")
      .withIndex("by_hashedKey", (q) => q.eq("hashedKey", args.hashedKey))
      .unique();
    if (!key || key.revokedAt !== undefined) return null;
    const now = Date.now();
    if (key.lastUsedAt === undefined || now - key.lastUsedAt > LAST_USED_WRITE_INTERVAL_MS) {
      await ctx.db.patch(key._id, { lastUsedAt: now });
    }
    return { userId: key.userId, scope: apiKeyScope(key) };
  },
});
