/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { registerPasskey } from "../node_modules/@convex-dev/auth/src/testing/passkey.ts";
import { registerPassword } from "../node_modules/@convex-dev/auth/src/testing/password.ts";
import { registerUsername } from "../node_modules/@convex-dev/auth/src/testing/username.ts";
import { api, internal } from "./_generated/api";
import { PRIVATE_APP_MESSAGE } from "./authErrors";
import { RECENT_SIGN_IN_MS, REPLACED_SESSION_MS } from "./lib/passkeys";
import schema from "./schema";
import { TEST_USERNAME } from "./users";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const PASSWORD = "verify-statements-local-only";
const method = { name: "usernamePasskey" as const, profile: {} };

process.env.CONVEX_CLOUD_URL = "http://127.0.0.1:3210";

beforeEach(() => {
  vi.useFakeTimers();
  process.env.TEST_SIGNIN_ENABLED = "1";
  process.env.ALLOWED_GITHUB_LOGIN = "m@example.com";
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.TEST_SIGNIN_ENABLED;
});

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPasskey(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

/** A client carrying a real session, minted by the test-only sign-in. */
async function signedIn(t: ReturnType<typeof setup>) {
  await t.mutation(internal.users.seedTestUser, { password: PASSWORD });
  const result = await t.mutation(api.auth.signInWithUsernamePassword, { username: TEST_USERNAME, password: PASSWORD });
  if (result.status !== "complete") throw new Error("test sign-in failed");
  const { sub } = JSON.parse(atob(result.tokens.accessToken.split(".")[1])) as { sub: string };
  return t.withIdentity({ subject: sub });
}

const ORIGIN = "http://localhost:3000";
const bytes = (...parts: (number[] | Uint8Array | ArrayBuffer | string)[]) =>
  Uint8Array.from(
    parts.flatMap((part) => [...(typeof part === "string" ? new TextEncoder().encode(part) : new Uint8Array(part))]),
  );
const base64url = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** One integer of a DER signature: no leading zeros, except one that keeps it positive. */
function derInteger(value: Uint8Array) {
  const trimmed = value.slice(value.findIndex((byte) => byte !== 0));
  const body = trimmed[0] & 0x80 ? bytes([0], trimmed) : trimmed;
  return bytes([0x02, body.length], body);
}

/** A device that makes one passkey and signs in with it, as a browser would report it. */
async function device() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const id = base64url(credentialId);
  const credential = { id, rawId: id, type: "public-key" as const, clientExtensionResults: {} };
  const rpIdHash = await crypto.subtle.digest("SHA-256", bytes("localhost"));
  const clientData = (type: string, challenge: string) =>
    bytes(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
  let userHandle = "";

  return {
    create(options: { challenge: string; user: { id: string } }) {
      userHandle = options.user.id;
      const cosePublicKey = bytes(
        [0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20],
        publicKey.slice(1, 33),
        [0x22, 0x58, 0x20],
        publicKey.slice(33),
      );
      // 0x45: user present, user verified, credential included. Then a zero counter and device model.
      const authData = bytes(rpIdHash, [0x45], new Uint8Array(4 + 16), [0, 16], credentialId, cosePublicKey);
      const attestationObject = bytes(
        [0xa3, 0x63],
        "fmt",
        [0x64],
        "none",
        [0x67],
        "attStmt",
        [0xa0, 0x68],
        "authData",
        [0x58, authData.length],
        authData,
      );
      return {
        ...credential,
        response: {
          clientDataJSON: base64url(clientData("webauthn.create", options.challenge)),
          attestationObject: base64url(attestationObject),
        },
      };
    },
    async get({ challenge }: { challenge: string }) {
      const clientDataJSON = clientData("webauthn.get", challenge);
      const authenticatorData = bytes(rpIdHash, [0x05], new Uint8Array(4));
      const signed = bytes(authenticatorData, await crypto.subtle.digest("SHA-256", clientDataJSON));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, signed));
      const pair = bytes(derInteger(raw.slice(0, 32)), derInteger(raw.slice(32)));
      return {
        ...credential,
        response: {
          clientDataJSON: base64url(clientDataJSON),
          authenticatorData: base64url(authenticatorData),
          signature: base64url(bytes([0x30, pair.length], pair)),
          userHandle,
        },
      };
    },
  };
}

// These use the component functions Convex Auth marks as internal, so this fails if an upgrade changes them.
test("a first passkey is added, signs in once per prompt, and stops when removed", async () => {
  process.env.ALLOWED_GITHUB_LOGIN = `${TEST_USERNAME}@localhost`;
  const t = setup();
  const owner = await signedIn(t);
  const macBook = await device();
  const response = macBook.create(await owner.mutation(api.passkeys.startAdd));
  expect(await owner.mutation(api.passkeys.finishAdd, { name: " MacBook ", response })).toMatchObject({
    success: true,
  });
  const [passkey] = await owner.query(api.passkeys.list);
  expect(passkey.name).toBe("MacBook");
  expect((await owner.mutation(api.passkeys.startAdd)).excludeCredentials).toMatchObject([{ id: response.id }]);

  const prompt = async () => {
    const { options } = await t.mutation(api.passkeys.startSignIn, { username: "" });
    return { response: await macBook.get(options) };
  };
  const answer = await prompt();
  expect(await t.mutation(api.auth.finishSignInWithUsernamePasskey, answer)).toMatchObject({ status: "complete" });
  expect(await t.mutation(api.auth.finishSignInWithUsernamePasskey, answer)).toMatchObject({ status: "error" });

  expect(await owner.mutation(api.passkeys.remove, { passkeyId: passkey.passkeyId })).toEqual({ success: true });
  expect(await owner.query(api.passkeys.list)).toEqual([]);
  expect(await t.mutation(api.auth.finishSignInWithUsernamePasskey, await prompt())).toMatchObject({
    status: "error",
    userError: { error: "UNKNOWN_CREDENTIAL" },
  });
});

test("signed-out callers can't list, add or remove passkeys", async () => {
  const t = setup();
  await expect(t.query(api.passkeys.list)).rejects.toThrow("Unauthenticated");
  await expect(t.mutation(api.passkeys.startAdd)).rejects.toThrow("Unauthenticated");
  await expect(t.mutation(api.passkeys.remove, { passkeyId: "x" })).rejects.toThrow("Unauthenticated");
});

test("a user without a passkey can start adding one, until the sign-in is 10 minutes old", async () => {
  const owner = await signedIn(setup());
  expect((await owner.mutation(api.passkeys.startAdd)).rp.id).toBe("localhost");
  vi.advanceTimersByTime(10 * 60 * 1000 + 1);
  await expect(owner.mutation(api.passkeys.startAdd)).rejects.toThrow("RECENT_SIGN_IN_REQUIRED");
  await expect(owner.mutation(api.passkeys.remove, { passkeyId: "x" })).rejects.toThrow("RECENT_SIGN_IN_REQUIRED");
});

test("signing in again ends the replaced session, but only from a recent sign-in", async () => {
  const t = setup();
  const old = await signedIn(t);
  const sessionId = (await old.run((ctx) => ctx.auth.getUserIdentity()))!.subject;
  expect(await old.mutation(api.passkeys.endReplacedSession, { sessionId })).toBe(false);
  vi.advanceTimersByTime(RECENT_SIGN_IN_MS + 1);
  const otherDevice = await signedIn(t);
  const current = await signedIn(t);
  const otherId = (await otherDevice.run((ctx) => ctx.auth.getUserIdentity()))!.subject;
  expect(await old.mutation(api.passkeys.endReplacedSession, { sessionId: otherId })).toBe(false);

  expect(await current.mutation(api.passkeys.endReplacedSession, { sessionId })).toBe(true);
  vi.advanceTimersByTime(REPLACED_SESSION_MS - 1);
  expect(await old.query(api.passkeys.list)).toEqual([]);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await expect(old.query(api.passkeys.list)).rejects.toThrow("Unauthenticated");
  expect(await otherDevice.query(api.passkeys.list)).toEqual([]);
  expect(await current.query(api.passkeys.list)).toEqual([]);
});

test("a passkey can't create a user, and only signs in the allowlisted email", async () => {
  const t = setup();
  await expect(t.mutation(internal.users.createPasskeyUser, { method })).rejects.toThrow(PRIVATE_APP_MESSAGE);
  const owner = await t.run((ctx) => ctx.db.insert("users", { email: "m@example.com" }));
  const other = await t.run((ctx) => ctx.db.insert("users", { email: "x@example.com" }));
  const blank = await t.run((ctx) => ctx.db.insert("users", {}));
  expect(await t.mutation(internal.users.onPasskeySignIn, { method, userId: owner })).toBeNull();
  for (const userId of [other, blank]) {
    await expect(t.mutation(internal.users.onPasskeySignIn, { method, userId })).rejects.toThrow(PRIVATE_APP_MESSAGE);
  }
});
