import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/**
 * Returns the signed-in user for UI queries and mutations. Throws when
 * there is no Convex Auth session. MCP functions use requireApiKeyUser.
 */
export async function requireSessionUser(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not signed in");
  return userId;
}

/** Throws a generic "Not found" unless the doc exists and belongs to the user. */
export function assertOwned<T extends { userId: Id<"users"> }>(
  doc: T | null,
  userId: Id<"users">,
): T {
  if (!doc || doc.userId !== userId) throw new ConvexError("Not found");
  return doc;
}
