/// <reference types="vite/client" />
import { readFileSync, writeFileSync } from "node:fs";
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { hashApiKey } from "./lib/apiKeys";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const OWNER_KEY = "yaft_owner-write-key";
const READ_KEY = "yaft_owner-read-key";
const OTHER_KEY = "yaft_other-user-key";
const REVOKED_KEY = "yaft_revoked-key";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", {});
    const other = await ctx.db.insert("users", {});
    const key = async (userId: Id<"users">, raw: string, extra = {}) =>
      ctx.db.insert("apiKeys", {
        userId,
        name: raw,
        prefix: raw.slice(0, 11),
        hashedKey: await hashApiKey(raw),
        createdAt: 0,
        ...extra,
      });
    // OWNER_KEY has no scope: a key from before scopes, so it is a write key.
    const ownerKey = await key(owner, OWNER_KEY);
    await key(owner, READ_KEY, { scope: "read" });
    await key(other, OTHER_KEY, { scope: "write" });
    await key(owner, REVOKED_KEY, { revokedAt: 1 });
    const trade = {
      type: "BUY" as const,
      priceUSD: 600,
      units: 1,
      transactionCostUSD: 1,
      investedCapitalUSD: 600,
      totalCapitalOutputUSD: 601,
      createdAt: 0,
    };
    await ctx.db.insert("transactions", { ...trade, userId: owner, date: "2026-01-15" });
    await ctx.db.insert("transactions", { ...trade, userId: other, date: "2026-02-20", priceUSD: 999 });
    return { owner, other, ownerKey };
  });
  return { t, ...ids };
}

let nextId = 1;
async function rpc(t: ReturnType<typeof convexTest>, authorization: string | null, method: string, params = {}) {
  const response = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(authorization === null ? {} : { Authorization: authorization }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const text = await response.text();
  const data = text.match(/^data: (.*)$/m)?.[1];
  return { status: response.status, body: data ? JSON.parse(data) : JSON.parse(text) };
}

const callTool = (t: ReturnType<typeof convexTest>, key: string, name: string, args = {}) =>
  rpc(t, `Bearer ${key}`, "tools/call", { name, arguments: args });

test("authenticate resolves a hashed key and records its use", async () => {
  const { t, owner, ownerKey } = await setup();
  expect(await t.mutation(internal.apiKeys.authenticate, { hashedKey: await hashApiKey(OWNER_KEY) })).toEqual({
    userId: owner,
    scope: "write",
  });
  expect((await t.run((ctx) => ctx.db.get(ownerKey)))?.lastUsedAt).toEqual(expect.any(Number));
  expect(await t.mutation(internal.apiKeys.authenticate, { hashedKey: await hashApiKey(READ_KEY) })).toMatchObject({
    scope: "read",
  });
  for (const raw of [REVOKED_KEY, "yaft_unknown"]) {
    expect(await t.mutation(internal.apiKeys.authenticate, { hashedKey: await hashApiKey(raw) })).toBeNull();
  }
});

test("/mcp answers the same 401 for a missing, malformed, unknown or revoked key", async () => {
  const { t } = await setup();
  for (const authorization of [
    null,
    "Bearer",
    "Basic eWFmdA==",
    "Bearer not-yaft",
    "Bearer yaft_unknown",
    `Bearer ${REVOKED_KEY}`,
    `Bearer ${OWNER_KEY} extra`,
    `Token ${OWNER_KEY}`,
  ]) {
    expect(await rpc(t, authorization, "tools/list"), String(authorization)).toEqual({
      status: 401,
      body: { error: "invalid_token", error_description: "No authorization provided" },
    });
  }
});

test("a key only sees its own user's transactions", async () => {
  const { t } = await setup();
  const own = await callTool(t, OWNER_KEY, "list_transactions");
  expect(own.body.result.structuredContent.transactions.map((tx: { date: string }) => tx.date)).toEqual(["2026-01-15"]);
  const other = await callTool(t, OTHER_KEY, "list_transactions");
  expect(other.body.result.structuredContent.transactions.map((tx: { priceUSD: number }) => tx.priceUSD)).toEqual([
    999,
  ]);
});

test("read keys can't add purchases; write keys and unscoped old keys can", async () => {
  const { t, owner } = await setup();
  const purchase = { date: "2026-03-01", priceUSD: 610, units: 1, transactionCostUSD: 1 };
  const refused = await callTool(t, READ_KEY, "add_purchase", purchase);
  expect(refused.body.result).toMatchObject({
    isError: true,
    content: [
      { type: "text", text: "This API key is read-only. Create a write key under AI access to record purchases." },
    ],
  });
  expect((await callTool(t, READ_KEY, "list_transactions")).body.result.isError).toBeUndefined();

  const added = await callTool(t, OWNER_KEY, "add_purchase", purchase);
  expect(added.body.result.structuredContent.transaction).toMatchObject({ date: "2026-03-01", priceUSD: 610 });
  const dates = await t.run(async (ctx) =>
    (await ctx.db.query("transactions").collect()).filter((tx) => tx.userId === owner).map((tx) => tx.date),
  );
  expect(dates.sort()).toEqual(["2026-01-15", "2026-03-01"]);
});

const statement = {
  card: { issuer: "UOB", last4: "4821" },
  statementMonth: "2026-12",
  periodStart: "2026-11-16",
  periodEnd: "2026-12-15",
  printedTotal: "108.20",
  source: { kind: "pdf", sha256: "d".repeat(64), filename: "d.pdf" },
  rows: [
    {
      txnDate: "2026-12-03",
      description: "SHOPEE SINGAPORE MP",
      amount: "148.10",
      kind: "purchase",
      category: "Shopping",
    },
    {
      txnDate: "2026-12-08",
      description: "UNIQLO ION · REFUND",
      amount: "-39.90",
      kind: "refund",
      category: "Shopping",
    },
  ],
};

async function withCard(t: ReturnType<typeof convexTest>, owner: Id<"users">) {
  await t.run((ctx) =>
    ctx.db.insert("cards", {
      userId: owner,
      issuer: "UOB",
      product: "PPV",
      last4: "4821",
      label: "UOB PPV",
      sortOrder: 0,
    }),
  );
}

test("statement write tools refuse read keys; read tools work for them", async () => {
  const { t, owner } = await setup();
  await withCard(t, owner);
  for (const [tool, action] of [
    ["import_statement", "import statements"],
    ["replace_statement", "replace statements"],
  ]) {
    expect((await callTool(t, READ_KEY, tool, statement)).body.result).toEqual({
      isError: true,
      content: [{ type: "text", text: `This API key is read-only. Create a write key under AI access to ${action}.` }],
    });
  }
  expect((await t.run((ctx) => ctx.db.query("statements").collect())).length).toBe(0);
  expect((await callTool(t, READ_KEY, "list_cards")).body.result.structuredContent).toEqual({
    cards: [{ issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" }],
  });
});

test("statement tools pass structured results through", async () => {
  const { t, owner } = await setup();
  await withCard(t, owner);
  const dry = await callTool(t, OWNER_KEY, "import_statement", { ...statement, dryRun: true });
  expect(dry.body.result.structuredContent).toEqual({ ok: true, status: "dry_run_ok", rowCount: 2 });
  const imported = await callTool(t, OWNER_KEY, "import_statement", statement);
  expect(imported.body.result.structuredContent).toMatchObject({ ok: true, status: "imported", rowCount: 2 });

  const unknown = await callTool(t, OWNER_KEY, "import_statement", {
    ...statement,
    card: { issuer: "Citi", last4: "9999" },
    source: { kind: "pdf", sha256: "e".repeat(64), filename: "e.pdf" },
  });
  expect(unknown.body.result).toMatchObject({
    isError: true,
    structuredContent: { ok: false, error: "unknown_card", knownCards: [{ issuer: "UOB", last4: "4821" }] },
  });
  const spending = await callTool(t, READ_KEY, "get_spending", { month: "2026-12" });
  expect(spending.body.result.structuredContent).toMatchObject({ outgoingCents: 14810, flaggedCount: 1 });
});

test("process_statements prompt is listed and gives the steps", async () => {
  const { t } = await setup();
  const prompts = await rpc(t, `Bearer ${READ_KEY}`, "prompts/list");
  expect(prompts.body.result.prompts.map((p: { name: string }) => p.name)).toEqual(["process_statements"]);
  const prompt = await rpc(t, `Bearer ${READ_KEY}`, "prompts/get", { name: "process_statements" });
  const text: string = prompt.body.result.messages[0].content.text;
  for (const step of [
    "SHA-256",
    "list_cards",
    "list_categories",
    "dryRun: true",
    "replace_statement",
    "printedTotal",
  ]) {
    expect(text).toContain(step);
  }
});

type JsonSchema = { type?: string; properties?: Record<string, JsonSchema>; required?: string[]; enum?: unknown[] };
type ListedTool = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: { readOnlyHint?: boolean };
};

function renderDocs(tools: ListedTool[], prompts: { name: string; description: string; text: string }[]) {
  const input = ({ properties = {}, required = [] }: JsonSchema) => {
    const fields = Object.entries(properties).map(
      ([name, schema]) =>
        `\`${name}\` (${schema.enum ? "enum" : (schema.type ?? "any")}${required.includes(name) ? "" : ", optional"})`,
    );
    return fields.length ? fields.join(", ") : "none";
  };
  return [
    "# MCP tools",
    "",
    "Generated by `npm run docs:mcp` from the tools registered on `/mcp` (convex/http.ts). Do not edit by hand.",
    "",
    ...tools.flatMap((tool) => [
      `## ${tool.name} (${tool.annotations?.readOnlyHint ? "read" : "write"})`,
      "",
      tool.description,
      "",
      `Input: ${input(tool.inputSchema)}`,
      "",
    ]),
    ...prompts.flatMap((prompt) => [`## Prompt: ${prompt.name}`, "", prompt.description, "", prompt.text, ""]),
  ].join("\n");
}

test("docs/mcp-tools.md matches the registered tools", async () => {
  const { t } = await setup();
  const tools = (await rpc(t, `Bearer ${READ_KEY}`, "tools/list")).body.result.tools;
  const listed: { name: string; description: string }[] = (await rpc(t, `Bearer ${READ_KEY}`, "prompts/list")).body
    .result.prompts;
  const prompts = await Promise.all(
    listed.map(async (prompt) => {
      const got = await rpc(t, `Bearer ${READ_KEY}`, "prompts/get", { name: prompt.name });
      return {
        ...prompt,
        text: got.body.result.messages.map((m: { content: { text: string } }) => m.content.text).join("\n\n"),
      };
    }),
  );
  const doc = renderDocs(tools, prompts);
  const path = new URL("../docs/mcp-tools.md", import.meta.url);
  if (process.env.UPDATE_MCP_DOCS) writeFileSync(path, doc);
  expect(readFileSync(path, "utf8")).toBe(doc);
});
