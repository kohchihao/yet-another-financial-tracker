import { components, internal } from "./_generated/api";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupGithub } from "@convex-dev/auth/methods/github/server";
import { setupUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import { PASSKEY_ORIGIN, PASSKEY_RP_ID } from "./lib/passkeys";

const auth = setupConvexAuth({
  component: components.auth,
  sessionMaxLifetimeSeconds: 5 * 24 * 60 * 60,
});
export const { signOut, refreshSession, isAuthenticated } = auth;

export const { startSignInWithGithub, completeSignInWithGithub } = setupGithub(auth, {
  component: components.authGithub,
  allowedRedirectOrigins: ["http://localhost:3000", "https://fin-koh.vercel.app", "https://stonks.kohchihao.com"],
}).attachUserCallbacks({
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

// Passkeys only sign in the existing owner. createPasskeyUser refuses sign-up;
// passkeys are added by a signed-in user in convex/passkeys.ts.
export const {
  startAutofillSignInWithUsernamePasskey,
  finishSignInWithUsernamePasskey,
  finishSignUpWithUsernamePasskey,
} = setupUsernamePasskey(auth, {
  component: components.authPasskey,
  usernameComponent: components.authUsername,
  rpId: PASSKEY_RP_ID,
  rpName: "CSPX Tracker",
  origin: PASSKEY_ORIGIN,
}).attachUserCallbacks({
  createUser: internal.users.createPasskeyUser,
  onSignIn: internal.users.onPasskeySignIn,
});
