import { setupConvexAuthServer } from "@convex-dev/auth/ssr";
import { api } from "@/convex/_generated/api";

export const auth = setupConvexAuthServer({
  convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
  refreshSession: api.auth.refreshSession,
  signOut: api.auth.signOut,
  // signInWithUsernamePassword is the test-only sign-in; Convex refuses it
  // unless TEST_SIGNIN_ENABLED is "1" on the deployment.
  signIn: [
    api.auth.completeSignInWithGithub,
    api.auth.finishSignInWithUsernamePasskey,
    api.auth.signInWithUsernamePassword,
  ],
  cookieOptions: { secure: process.env.NODE_ENV === "production" },
});
