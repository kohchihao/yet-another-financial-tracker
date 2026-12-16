import { components, internal } from "./_generated/api";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupGithub } from "@convex-dev/auth/methods/github/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";

const auth = setupConvexAuth({
  component: components.auth,
  sessionMaxLifetimeSeconds: 5 * 24 * 60 * 60,
});
export const { signOut, refreshSession, isAuthenticated } = auth;

export const { startSignInWithGithub, completeSignInWithGithub } = setupGithub(
  auth,
  {
    component: components.authGithub,
    allowedRedirectOrigins: [
      "http://localhost:3000",
      "https://fin-koh.vercel.app",
      "https://stonks.kohchihao.com",
      "https://fin-koh-git-feat-spending-v2-marcus-kohs-projects.vercel.app",
    ],
  },
).attachUserCallbacks({
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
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
