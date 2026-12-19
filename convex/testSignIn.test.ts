/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, expect, test } from "vitest";
import { registerPassword } from "../node_modules/@convex-dev/auth/src/testing/password.ts";
import { registerUsername } from "../node_modules/@convex-dev/auth/src/testing/username.ts";
import { api, components, internal } from "./_generated/api";
import { PRIVATE_APP_MESSAGE } from "./authErrors";
import schema from "./schema";
import { TEST_USERNAME } from "./users";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const PASSWORD = "verify-statements-local-only";

process.env.ALLOWED_GITHUB_LOGIN = "m@example.com";
process.env.CONVEX_CLOUD_URL = "http://127.0.0.1:3210";

afterEach(() => {
  delete process.env.TEST_SIGNIN_ENABLED;
});

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

const github = {
  name: "github" as const,
  profile: {
    id: "1000001",
    login: "marcus-fake",
    email: "m@example.com",
    emailVerified: true,
  },
};

test("flag off: seeding and test sign-in are refused", async () => {
  const t = setup();
  await expect(
    t.mutation(internal.users.seedTestUser, { password: PASSWORD }),
  ).rejects.toThrow(PRIVATE_APP_MESSAGE);

  process.env.TEST_SIGNIN_ENABLED = "1";
  await t.mutation(internal.users.seedTestUser, { password: PASSWORD });

  for (const value of [undefined, "", "0", "true"]) {
    if (value === undefined) delete process.env.TEST_SIGNIN_ENABLED;
    else process.env.TEST_SIGNIN_ENABLED = value;
    await expect(
      t.mutation(api.auth.signInWithUsernamePassword, {
        username: TEST_USERNAME,
        password: PASSWORD,
      }),
    ).rejects.toThrow(PRIVATE_APP_MESSAGE);
  }
});

test("flag on: the test user is admitted", async () => {
  process.env.TEST_SIGNIN_ENABLED = "1";
  const t = setup();
  const userId = await t.mutation(internal.users.seedTestUser, {
    password: PASSWORD,
  });
  const result = await t.mutation(api.auth.signInWithUsernamePassword, {
    username: TEST_USERNAME,
    password: PASSWORD,
  });
  expect(result.status).toBe("complete");
  if (result.status === "complete") expect(result.tokens.userId).toBe(userId);
});

test("flag on: any other user is refused", async () => {
  process.env.TEST_SIGNIN_ENABLED = "1";
  const t = setup();
  await t.mutation(internal.users.seedTestUser, { password: PASSWORD });

  expect(
    await t.mutation(api.auth.signInWithUsernamePassword, {
      username: "someone-else",
      password: PASSWORD,
    }),
  ).toEqual({ status: "error", userError: { error: "USER_NOT_FOUND" } });

  // A password account under another username still cannot sign in.
  const otherId = await t.run((ctx) => ctx.db.insert("users", {}));
  await t.run(async (ctx) => {
    await ctx.runMutation(components.authUsername.public.setUsername, {
      userId: otherId,
      username: "intruder",
    });
    await ctx.runMutation(
      components.authPassword.public._internal_dangerous_setPassword,
      { userId: otherId, password: PASSWORD, minimumLength: 8 },
    );
  });
  await expect(
    t.mutation(api.auth.signInWithUsernamePassword, {
      username: "intruder",
      password: PASSWORD,
    }),
  ).rejects.toThrow(PRIVATE_APP_MESSAGE);

  // Sign-up is not exported; the test createUser refuses if ever reached.
  await expect(
    t.mutation(internal.users.createTestUser, {
      method: { name: "usernamePassword", profile: {} },
    }),
  ).rejects.toThrow(PRIVATE_APP_MESSAGE);
});

test("GitHub allowlist is the same with the flag on or off", async () => {
  for (const flag of [undefined, "1"]) {
    if (flag === undefined) delete process.env.TEST_SIGNIN_ENABLED;
    else process.env.TEST_SIGNIN_ENABLED = flag;
    const t = setup();
    const userId = await t.mutation(internal.users.createUser, { method: github });
    expect(
      await t.mutation(internal.users.onSignIn, { method: github, userId }),
    ).toBeNull();
    await expect(
      t.mutation(internal.users.onSignIn, {
        method: {
          ...github,
          profile: { ...github.profile, email: "someone@example.com" },
        },
        userId,
      }),
    ).rejects.toThrow(PRIVATE_APP_MESSAGE);
  }
});
