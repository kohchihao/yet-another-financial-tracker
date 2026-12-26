import { getAuthUserId } from "@convex-dev/auth/server";
import { vGithubProfile } from "@convex-dev/auth/methods/github/server";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import { ConvexError, v } from "convex/values";
import { PRIVATE_APP_MESSAGE } from "./authErrors";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, internalMutation, query } from "./_generated/server";

export const TEST_USERNAME = "verify-statements";

function requireTestSignIn() {
  if (env.TEST_SIGNIN_ENABLED !== "1") {
    throw new ConvexError(PRIVATE_APP_MESSAGE);
  }
}

const vMethod = v.object({ name: v.literal("github"), profile: vGithubProfile });

export const createUser = internalMutation({
  args: { method: vMethod },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {});
  },
});

export const onSignIn = internalMutation({
  args: { method: vMethod, userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { method, userId }) => {
    const { profile } = method;
    if (!profile.emailVerified || profile.email !== env.ALLOWED_GITHUB_LOGIN) {
      throw new ConvexError(PRIVATE_APP_MESSAGE);
    }
    await ctx.db.patch(userId, {
      name: profile.name,
      email: profile.email,
      image: profile.avatarUrl,
    });
    return null;
  },
});

const vPasskeyMethod = v.object({ name: v.literal("usernamePasskey"), profile: v.object({}) });

export const createPasskeyUser = internalMutation({
  args: { method: vPasskeyMethod },
  returns: v.id("users"),
  handler: async () => {
    throw new ConvexError(PRIVATE_APP_MESSAGE);
  },
});

/** Re-checks the allowlist, so changing ALLOWED_GITHUB_LOGIN also locks out old passkeys. */
export const onPasskeySignIn = internalMutation({
  args: { method: vPasskeyMethod, userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get("users", userId);
    if (!user?.email || user.email !== env.ALLOWED_GITHUB_LOGIN) {
      throw new ConvexError(PRIVATE_APP_MESSAGE);
    }
    return null;
  },
});

const vTestMethod = v.object({
  name: v.literal("usernamePassword"),
  profile: v.object({}),
});

// Sign-up is not exported, so this only satisfies the method's wiring.
export const createTestUser = internalMutation({
  args: { method: vTestMethod },
  returns: v.id("users"),
  handler: async () => {
    throw new ConvexError(PRIVATE_APP_MESSAGE);
  },
});

export const onTestSignIn = internalMutation({
  args: { method: vTestMethod, userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    requireTestSignIn();
    const username = await ctx.runQuery(components.authUsername.public.getUsername, {
      userId,
    });
    if (username !== TEST_USERNAME) {
      throw new ConvexError(PRIVATE_APP_MESSAGE);
    }
    return null;
  },
});

export const seedTestUser = internalMutation({
  args: { password: v.string() },
  returns: v.id("users"),
  handler: async (ctx, { password }) => {
    requireTestSignIn();
    const existing = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, {
      username: TEST_USERNAME,
    });
    const userId =
      (existing as Id<"users"> | null) ??
      (await ctx.db.insert("users", {
        name: "Verify Statements",
        email: `${TEST_USERNAME}@localhost`,
      }));
    if (existing === null) {
      await ctx.runMutation(components.authUsername.public.setUsername, {
        userId,
        username: TEST_USERNAME,
      });
    }
    const result = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
      userId,
      password,
      minimumLength: DEFAULT_MIN_PASSWORD_LENGTH,
    });
    if (!result.success) {
      throw new ConvexError(result.userError.error);
    }
    return userId;
  },
});

export const viewer = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return ctx.db.get(userId);
  },
});
