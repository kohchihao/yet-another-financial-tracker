import type { StartAutofillSignInResult } from "@convex-dev/auth/methods/username-passkey/server";
import { ConvexError, v } from "convex/values";
import { api, components, internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { PASSKEY_ORIGIN, PASSKEY_RP_ID, RECENT_SIGN_IN_MS, REPLACED_SESSION_MS } from "./lib/passkeys";
import { requireUser } from "./lib/session";

// Convex Auth's own "add a passkey" functions refuse a user who has none yet, and
// its remove refuses the last one. The owner starts with GitHub only, so these call
// the passkey component directly. `package.json` pins the exact version for that reason.
const passkeys = components.authPasskey.registration;

/** Convex bytes to the unpadded base64url that WebAuthn JSON uses. */
function base64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** The signed-in user, their sessions, and whether this one began in the last 10 minutes. */
async function currentSession(ctx: MutationCtx) {
  const userId = await requireUser(ctx);
  const sessionId = (await ctx.auth.getUserIdentity())!.subject;
  const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
  const session = sessions.find((s) => s.sessionId === sessionId);
  const recent = session !== undefined && Date.now() - session.creationTime <= RECENT_SIGN_IN_MS;
  return { userId, sessionId, sessions, recent };
}

/**
 * The signed-in user, if this session began in the last 10 minutes. A stolen
 * older session then can't add a passkey and keep access after it expires.
 * The error names the session, for `endReplacedSession` after the new sign-in.
 */
async function requireRecentSignIn(ctx: MutationCtx) {
  const { userId, sessionId, recent } = await currentSession(ctx);
  if (!recent) throw new ConvexError({ code: "RECENT_SIGN_IN_REQUIRED", sessionId });
  return userId;
}

/** Where passkeys work. The web app hides them on any other address, such as a preview link. */
export const allowedOrigin = query({
  args: {},
  returns: v.string(),
  handler: async () => PASSKEY_ORIGIN,
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const rows = await ctx.runQuery(passkeys.listPasskeys, { userId });
    return rows.map(({ passkeyId, name, createdAt }) => ({ passkeyId, name: name ?? "Passkey", createdAt }));
  },
});

/** The options for the browser's "create a passkey" prompt. This is the step that needs a recent sign-in. */
export const startAdd = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireRecentSignIn(ctx);
    const user = await ctx.db.get("users", userId);
    const label = user?.email ?? "owner";
    const { challenge, userHandle, excludeCredentials } = await ctx.runMutation(
      passkeys.startRegistrationForExistingUser,
      { verifiedUserId: userId },
    );
    return {
      rp: { id: PASSKEY_RP_ID, name: "CSPX Tracker" },
      user: { id: base64url(userHandle), name: label, displayName: user?.name ?? label },
      challenge: base64url(challenge),
      // The two algorithms the passkey component accepts: ES256 and RS256.
      pubKeyCredParams: [-7, -257].map((alg) => ({ alg, type: "public-key" as const })),
      timeout: 9 * 60 * 1000,
      excludeCredentials: excludeCredentials.map(({ id, transports }) => ({
        id: base64url(id),
        type: "public-key" as const,
        transports,
      })),
      authenticatorSelection: {
        residentKey: "required" as const,
        requireResidentKey: true,
        userVerification: "required" as const,
      },
      attestation: "none" as const,
    };
  },
});

/**
 * Stores the passkey the browser made. The challenge inside `response` came from
 * `startAdd` for this same user and lasts 10 minutes, so the sign-in isn't checked
 * for age again: a prompt left open past the limit still finishes.
 */
export const finishAdd = mutation({
  args: {
    name: v.string(),
    response: v.object({
      id: v.string(),
      rawId: v.string(),
      response: v.object({
        clientDataJSON: v.string(),
        attestationObject: v.string(),
        transports: v.optional(v.array(v.string())),
      }),
      clientExtensionResults: v.object({}),
      type: v.literal("public-key"),
    }),
  },
  handler: async (ctx, { name, response }) => {
    const userId = await requireUser(ctx);
    return await ctx.runMutation(passkeys._internal_dangerous_finishRegistrationForExistingUser, {
      expectedRpId: PASSKEY_RP_ID,
      expectedOrigin: PASSKEY_ORIGIN,
      verifiedUserId: userId,
      name: name.trim(),
      response,
    });
  },
});

/** GitHub stays as a way in, so the last passkey can go too. */
export const remove = mutation({
  args: { passkeyId: v.string() },
  handler: async (ctx, { passkeyId }) => {
    const userId = await requireRecentSignIn(ctx);
    return await ctx.runMutation(passkeys.deletePasskey, { userId, passkeyId });
  },
});

/**
 * Ends the session that "Sign in again" replaced, after a delay for other open tabs. Only a recent
 * sign-in may do this, so a stolen session can't sign the owner out. Returns whether it is settled:
 * false means the new sign-in hasn't happened yet.
 */
export const endReplacedSession = mutation({
  args: { sessionId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { sessionId }) => {
    const current = await currentSession(ctx);
    if (!current.recent || sessionId === current.sessionId) return false;
    if (current.sessions.some((s) => s.sessionId === sessionId)) {
      await ctx.scheduler.runAfter(REPLACED_SESSION_MS, internal.passkeys.revokeSession, { sessionId });
    }
    return true;
  },
});

export const revokeSession = internalMutation({
  args: { sessionId: v.string() },
  returns: v.null(),
  handler: async (ctx, { sessionId }) => {
    await ctx.runMutation(components.auth.public.revokeSessions, { sessionIds: [sessionId] });
    return null;
  },
});

/**
 * The start of a passkey sign-in, for `useSignInWithUsernamePasskey`. The hook sends a
 * username, which isn't used: the browser offers every passkey it has for this site.
 */
export const startSignIn = mutation({
  args: { username: v.string() },
  handler: async (ctx): Promise<StartAutofillSignInResult & { success: true; step: "authenticate" }> => {
    const { options }: StartAutofillSignInResult = await ctx.runMutation(
      api.auth.startAutofillSignInWithUsernamePasskey,
      {},
    );
    return { success: true, step: "authenticate", options };
  },
});
