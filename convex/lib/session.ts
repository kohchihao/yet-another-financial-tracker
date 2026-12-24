import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";

/** The signed-in user's id; throws without a Convex Auth session. */
export async function requireUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Unauthenticated");
  return userId;
}

/** `requireUser` for actions. */
export async function requireUserInAction(ctx: ActionCtx) {
  // auth 2.0.0 types runQuery from convex 1.48; 1.50's action runQuery differs. Documented as supported in actions. Remove when @convex-dev/auth fixes the type.
  return requireUser(ctx as unknown as QueryCtx);
}
