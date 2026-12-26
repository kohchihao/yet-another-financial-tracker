import { ConvexError } from "convex/values";
import { PRIVATE_APP_MESSAGE } from "../../../convex/authErrors";

/** What `convex/passkeys.ts` throws when the sign-in is more than 10 minutes old. */
export const isRecentSignInRequired = (error: unknown): error is ConvexError<{ code: string; sessionId: string }> =>
  error instanceof ConvexError && error.data?.code === "RECENT_SIGN_IN_REQUIRED";

/** Why a passkey sign-in failed. Takes the `userError` of the sign-in hook, which holds anything thrown in `cause`. */
export function passkeySignInMessage(userError: { error: string; cause?: unknown }): string {
  switch (userError.error) {
    case "CEREMONY_ABORTED":
      return "Not signed in. The prompt closed or timed out.";
    case "UNKNOWN_CREDENTIAL":
      return "That passkey was removed from this account. Sign in with GitHub instead.";
    case "CHALLENGE_EXPIRED":
      return "That took too long. Please try again.";
    default: {
      const { cause } = userError;
      if (cause instanceof ConvexError && cause.data === PRIVATE_APP_MESSAGE) return PRIVATE_APP_MESSAGE;
      console.error("Passkey sign-in failed:", userError);
      return "Couldn't sign in with a passkey. Please try again.";
    }
  }
}

/** Why a passkey wasn't added. `code` is a browser error name or a `finishAdd` error. */
export function addPasskeyMessage(code: string): string {
  switch (code) {
    case "NotAllowedError":
    case "AbortError":
      return "Not added. The prompt closed or timed out.";
    case "InvalidStateError":
      return "This device already has a passkey for this account.";
    case "INVALID_NAME":
      return "That name can't be used. Try letters and numbers.";
    case "CHALLENGE_EXPIRED":
      return "Not added. That took too long. Please try again.";
    default:
      return "Couldn't add the passkey. Please try again.";
  }
}

/**
 * The name without invisible characters, which a paste can bring along. The server refuses them,
 * but only after the device has made the passkey.
 */
export const cleanPasskeyName = (name: string) =>
  name.replace(/[\p{Cc}\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, "").trim();

/** A first guess at the passkey's name, which the owner can change. */
export function deviceName(userAgent: string): string {
  const names: [RegExp, string][] = [
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android phone"],
    [/Macintosh/, "Mac"],
    [/Windows/, "Windows PC"],
  ];
  return names.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "This device";
}
