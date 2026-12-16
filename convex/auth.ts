import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { env, mutation, type MutationCtx } from "./_generated/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupGithub } from "@convex-dev/auth/methods/github/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";

const auth = setupConvexAuth({
  component: components.auth,
  sessionMaxLifetimeSeconds: 5 * 24 * 60 * 60,
});
export const { signOut, refreshSession, isAuthenticated } = auth;

const github = setupGithub(auth, {
  component: components.authGithub,
  allowedRedirectOrigins: [
    "http://localhost:3000",
    "https://fin-koh.vercel.app",
    "https://stonks.kohchihao.com",
  ],
}).attachUserCallbacks({
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
});
export const { completeSignInWithGithub } = github;

const VERCEL_PREVIEW_ORIGINS = [
  /^https:\/\/fin-koh-[a-z0-9]{9}-marcus-kohs-projects\.vercel\.app$/,
  /^https:\/\/fin-koh-git-[a-z0-9-]+-marcus-kohs-projects\.vercel\.app$/,
];

function vercelPreviewOrigin(redirectTo: string) {
  if (env.ALLOW_VERCEL_PREVIEW_ORIGINS !== "1") return null;
  let url: URL;
  try {
    url = new URL(redirectTo);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;
  return VERCEL_PREVIEW_ORIGINS.some((origin) => origin.test(url.origin))
    ? url.origin
    : null;
}

type StartSignInResult = { redirect: string; state: string };
type StartSignIn = {
  _handler: (
    ctx: MutationCtx,
    args: { redirectTo: string },
  ) => Promise<StartSignInResult>;
};

// The library only takes a fixed origin list, so a preview origin gets the
// library's own start mutation, built for that one origin on a throwaway core
// (a core binds "github" once; start never touches the core).
export const startSignInWithGithub = mutation({
  args: { redirectTo: v.string() },
  returns: v.object({ redirect: v.string(), state: v.string() }),
  handler: async (ctx, args): Promise<StartSignInResult> => {
    const previewOrigin = vercelPreviewOrigin(args.redirectTo);
    const start: unknown =
      previewOrigin === null
        ? github.startSignInWithGithub
        : setupGithub(setupConvexAuth({ component: components.auth }), {
            component: components.authGithub,
            allowedRedirectOrigins: [previewOrigin],
          }).attachUserCallbacks({ createUser: internal.users.createUser })
            .startSignInWithGithub;
    return await (start as StartSignIn)._handler(ctx, args);
  },
});

// Test-only sign-in for local verification. Sign-up is not exported: the one
// test user is seeded by internal.users.seedTestUser, and onTestSignIn refuses
// everyone unless TEST_SIGNIN_ENABLED is "1".
export const { signInWithUsernamePassword } = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({
  createUser: internal.users.createTestUser,
  onSignIn: internal.users.onTestSignIn,
});
