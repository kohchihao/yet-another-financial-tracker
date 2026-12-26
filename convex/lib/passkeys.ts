import { env } from "../_generated/server";

/** The domain passkeys belong to. Changing it makes every existing passkey stop working. */
export const PASSKEY_RP_ID = env.PASSKEY_RP_ID ?? "localhost";
/** The only page origin that may use them. The web app compares it with its own origin, which has no trailing slash. */
export const PASSKEY_ORIGIN = (env.PASSKEY_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");

/** Adding or removing a passkey needs a sign-in this recent. */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;

/**
 * How long a session lives on after "Sign in again" replaces it. Other open tabs still use it until
 * their one-minute token renews. If it ended before that, Convex Auth would sign those tabs out, and
 * with them the new session, because the tabs share its cookie.
 */
export const REPLACED_SESSION_MS = 5 * 60 * 1000;
