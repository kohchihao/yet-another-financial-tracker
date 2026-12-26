import { ConvexError } from "convex/values";
import { expect, test, vi } from "vitest";
import { PRIVATE_APP_MESSAGE } from "../../../convex/authErrors";
import {
  addPasskeyMessage,
  cleanPasskeyName,
  deviceName,
  isRecentSignInRequired,
  passkeySignInMessage,
} from "./passkeyMessages";

test("only the recent sign-in error asks for a new sign-in", () => {
  expect(isRecentSignInRequired(new ConvexError({ code: "RECENT_SIGN_IN_REQUIRED", sessionId: "s" }))).toBe(true);
  expect(isRecentSignInRequired(new ConvexError("Unauthenticated"))).toBe(false);
  expect(isRecentSignInRequired(new Error("RECENT_SIGN_IN_REQUIRED"))).toBe(false);
});

test("a refused account is named; other thrown errors stay hidden", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(passkeySignInMessage({ error: "OTHER_ERROR", cause: new ConvexError(PRIVATE_APP_MESSAGE) })).toBe(
    PRIVATE_APP_MESSAGE,
  );
  expect(log).not.toHaveBeenCalled();
  expect(passkeySignInMessage({ error: "OTHER_ERROR", cause: new Error("socket closed at 10.0.0.1") })).toBe(
    "Couldn't sign in with a passkey. Please try again.",
  );
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});

test("a closed prompt, a removed passkey and a second passkey each say what happened", () => {
  expect(passkeySignInMessage({ error: "CEREMONY_ABORTED" })).toContain("closed or timed out");
  expect(passkeySignInMessage({ error: "UNKNOWN_CREDENTIAL" })).toContain("GitHub");
  expect(addPasskeyMessage("NotAllowedError")).toBe(addPasskeyMessage("AbortError"));
  expect(addPasskeyMessage("InvalidStateError")).toContain("already has a passkey");
  expect(addPasskeyMessage("PROTOCOL_ERROR")).toBe("Couldn't add the passkey. Please try again.");
});

test("the suggested name comes from the device", () => {
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)")).toBe("iPhone");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("Mac");
  expect(deviceName("Mozilla/5.0 (X11; Linux x86_64)")).toBe("This device");
});

test("a pasted name loses the invisible characters the server refuses", () => {
  expect(cleanPasskeyName(" Mac\u200bBook\u200e\t ")).toBe("MacBook");
  expect(cleanPasskeyName("\u200b")).toBe("");
});
