import { env } from "../_generated/server";

/** The domain passkeys belong to. Changing it makes every existing passkey stop working. */
export const PASSKEY_RP_ID = env.PASSKEY_RP_ID ?? "localhost";
/** The only page origin that may use them. */
export const PASSKEY_ORIGIN = env.PASSKEY_ORIGIN ?? "http://localhost:3000";

/** Adding or removing a passkey needs a sign-in this recent. */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;
