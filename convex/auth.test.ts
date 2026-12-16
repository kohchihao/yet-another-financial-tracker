/// <reference types="vite/client" />
import { registerCore } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, expect, test } from "vitest";
import { registerGithubOauth } from "../node_modules/@convex-dev/auth/src/testing/github.ts";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

process.env.CLIENT_ID = "test-client-id";
// convex-test shares one env with components; a component's site URL includes
// its httpPrefix.
process.env.CONVEX_SITE_URL = "http://127.0.0.1:3211/oauth/github";

afterEach(() => {
  delete process.env.ALLOW_VERCEL_PREVIEW_ORIGINS;
});

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerGithubOauth(t);
  return t;
}

const PREVIEWS = [
  "https://fin-koh-git-feat-spending-v2-marcus-kohs-projects.vercel.app/dashboard",
  "https://fin-koh-git-some-other-branch-marcus-kohs-projects.vercel.app",
  "https://fin-koh-a1b2c3d4e-marcus-kohs-projects.vercel.app/",
  "https://FIN-KOH-GIT-X-MARCUS-KOHS-PROJECTS.vercel.app",
];

const LOOKALIKES = [
  "https://fin-koh-git-x-other-team.vercel.app",
  "http://fin-koh-git-x-marcus-kohs-projects.vercel.app",
  "https://x.fin-koh-git-x-marcus-kohs-projects.vercel.app",
  "https://fin-koh-a-marcus-kohs-projects.vercel.app:8443",
  "https://evil.com@fin-koh-a-marcus-kohs-projects.vercel.app",
  "https://fin-koh-a-marcus-kohs-projects.vercel.app@evil.com",
  "https://fin-koh-foo-marcus-kohs-projects.vercel.app.evil.com",
  "https://fin-koh-marcus-kohs-projects.vercel.app",
  "https://fin-koh_x-marcus-kohs-projects.vercel.app",
  "https://xfin-koh-a-marcus-kohs-projects.vercel.app",
  "https://evil.com/https://fin-koh-a-marcus-kohs-projects.vercel.app",
  "https://fin-koh-abc123def-x-marcus-kohs-projects.vercel.app",
  "https://fin-koh-abc123de-marcus-kohs-projects.vercel.app",
  "https://fin-koh-abc123defg-marcus-kohs-projects.vercel.app",
  "https://fin-koh-git-marcus-kohs-projects.vercel.app",
  "not a url",
];

async function start(t: ReturnType<typeof setup>, redirectTo: string) {
  return await t.mutation(api.auth.startSignInWithGithub, { redirectTo });
}

test("preview origins start sign-in only when the flag is 1", async () => {
  const t = setup();
  process.env.ALLOW_VERCEL_PREVIEW_ORIGINS = "1";
  for (const redirectTo of PREVIEWS) {
    const { redirect, state } = await start(t, redirectTo);
    expect(new URL(redirect).origin).toBe("https://github.com");
    expect(new URL(redirect).searchParams.get("client_id")).toBe(
      "test-client-id",
    );
    expect(state).not.toBe("");
  }

  for (const value of [undefined, "", "0", "true", "yes", " 1"]) {
    if (value === undefined) delete process.env.ALLOW_VERCEL_PREVIEW_ORIGINS;
    else process.env.ALLOW_VERCEL_PREVIEW_ORIGINS = value;
    for (const redirectTo of PREVIEWS) {
      await expect(start(t, redirectTo)).rejects.toThrow(
        "is not in allowedRedirectOrigins",
      );
    }
  }
});

test("the preview stores the original redirectTo", async () => {
  const t = setup();
  process.env.ALLOW_VERCEL_PREVIEW_ORIGINS = "1";
  const redirectTo = PREVIEWS[0];
  await start(t, redirectTo);
  const stored = await (
    t as typeof t & {
      runInComponent: (
        name: string,
        handler: (ctx: {
          db: {
            query: (table: "authorizationRequests") => {
              collect: () => Promise<{ redirectTo: string }[]>;
            };
          };
        }) => Promise<string[]>,
      ) => Promise<string[]>;
    }
  ).runInComponent("authGithub", async (ctx) =>
    (await ctx.db.query("authorizationRequests").collect()).map(
      (request) => request.redirectTo,
    ),
  );
  expect(stored).toEqual([redirectTo]);
});

test("lookalike origins are refused even with the flag", async () => {
  const t = setup();
  process.env.ALLOW_VERCEL_PREVIEW_ORIGINS = "1";
  for (const redirectTo of LOOKALIKES) {
    await expect(start(t, redirectTo), redirectTo).rejects.toThrow(
      /is not in allowedRedirectOrigins|must be an absolute URL/,
    );
  }
});

test("the exact origins pass without the flag; others are refused", async () => {
  const t = setup();
  for (const redirectTo of [
    "http://localhost:3000/dashboard",
    "https://fin-koh.vercel.app",
    "https://stonks.kohchihao.com/dashboard",
  ]) {
    const { state } = await start(t, redirectTo);
    expect(state).not.toBe("");
  }
  for (const redirectTo of [
    "https://evil.com",
    "http://fin-koh.vercel.app",
    "https://stonks.kohchihao.com:444",
  ]) {
    await expect(start(t, redirectTo)).rejects.toThrow(
      "is not in allowedRedirectOrigins",
    );
  }
});
