import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { passkeysMachine, type PasskeyOptions, type PasskeysEvent } from "@/features/auth/lib/passkeysMachine";
import { copyMachine, type CopyEvent } from "@/features/mcp/lib/copyMachine";
import { createKeyMachine, type CreateKeyEvent } from "@/features/mcp/lib/createKeyMachine";
import { addTradeMachine, type AddTradeEvent } from "@/features/portfolio/lib/addTradeMachine";
import { deleteTradeMachine, type DeleteTradeEvent } from "@/features/portfolio/lib/deleteTradeMachine";
import { importTradesMachine, type ImportTradesEvent } from "@/features/portfolio/lib/importTradesMachine";
import { priceMachine, type PriceEvent } from "@/features/portfolio/lib/priceMachine";
import { priceOverrideMachine, type PriceOverrideEvent } from "@/features/portfolio/lib/priceOverrideMachine";
import { addCardMachine, type AddCardEvent } from "@/features/statements/lib/addCardMachine";
import { bulkCategoryMachine, type BulkCategoryEvent } from "@/features/statements/lib/bulkCategoryMachine";
import { renameCardMachine, type RenameCardEvent } from "@/features/statements/lib/renameCardMachine";
import { transition, type Event, type Machine, type State } from "@/lib/machine";
import { requestMachine, type RequestEvent } from "@/lib/requestMachine";

// Walks every machine from its first state with the sample events below, writes docs/state-machines.md
// from what it finds, and fails when a state can't be reached or an event is never accepted.
// To add a machine: add it here with one sample of each event (more if the data decides where it
// leads), then run `npm run docs:machines`.

const row = { type: "BUY" as const, date: "2026-01-15", priceUSD: 600, units: 1, transactionCostUSD: 1 };
const error = "It failed.";
const request = 1;
const passkey = { passkeyId: "p1", name: "Mac" };

type Samples<E extends Event> = { [Type in E["type"]]: Omit<Extract<E, { type: Type }>, "type">[] };

function walk<S extends State, E extends Event>(file: string, machine: Machine<S, E>, samples: Samples<E>) {
  const events = Object.entries<object[]>(samples).flatMap(([type, list]) =>
    list.map((data) => ({ type, ...data }) as unknown as E),
  );
  // A Map can grow while it is walked, so new states get their turn too.
  const seen = new Map([[JSON.stringify(machine.initial), machine.initial]]);
  const edges = new Map<string, Set<string>>();
  for (const state of seen.values()) {
    if (seen.size > 5000) throw new Error(`${file}: too many states. Use simpler samples.`);
    for (const event of events) {
      const next = transition(machine, state, event);
      if (next === null) continue;
      const edge = `${state.status} --> ${next.status}`;
      edges.set(edge, (edges.get(edge) ?? new Set()).add(event.type));
      if (!seen.has(JSON.stringify(next))) seen.set(JSON.stringify(next), next);
    }
  }
  return {
    file,
    about: machine.about,
    states: machine.states as Record<string, string>,
    initial: machine.initial.status,
    events: Object.keys(samples),
    reached: new Set([...seen.values()].map((state) => state.status)),
    edges: [...edges].map(([edge, types]) => ({ edge, types: [...types] })),
  };
}

const MACHINES = [
  walk("features/portfolio/lib/addTradeMachine.ts", addTradeMachine, {
    opened: [{ today: "2026-01-15" }],
    changed: [{ change: { units: "1" } }],
    submitted: [{}],
    saved: [{}],
    saveFailed: [{ error }],
    closed: [{}],
  } satisfies Samples<AddTradeEvent>),
  walk("features/portfolio/lib/deleteTradeMachine.ts", deleteTradeMachine, {
    asked: [{}],
    cancelled: [{}],
    confirmed: [{}],
    deleted: [{}],
    deleteFailed: [{ error }],
  } satisfies Samples<DeleteTradeEvent>),
  walk("features/portfolio/lib/importTradesMachine.ts", importTradesMachine, {
    opened: [{}],
    fileChosen: [{ request }],
    fileRead: [
      { request, result: { valid: [row], errors: [] } },
      { request, result: { valid: [], errors: [{ row: 1, reason: error }] } },
    ],
    fileUnreadable: [{ request }],
    confirmed: [{}],
    importSucceeded: [{ count: 1 }],
    importFailed: [{ error }],
    closed: [{}],
  } satisfies Samples<ImportTradesEvent>),
  walk("features/portfolio/lib/priceMachine.ts", priceMachine, {
    requested: [{}],
    fetched: [{ quote: { priceUSD: 700, fetchedAt: 0 } }],
    fetchFailed: [{ error }],
  } satisfies Samples<PriceEvent>),
  walk("features/portfolio/lib/priceOverrideMachine.ts", priceOverrideMachine, {
    typed: [{ draft: "700" }, { draft: "" }],
    applied: [{}],
    cleared: [{}],
  } satisfies Samples<PriceOverrideEvent>),
  walk("features/statements/lib/bulkCategoryMachine.ts", bulkCategoryMachine, {
    toggled: [{ id: "row1" as Id<"spendRows"> }],
    selected: [{ ids: ["row1", "row2"] as Id<"spendRows">[] }, { ids: [] }],
    categoryPicked: [{ category: "Dining" }],
    submitted: [{ request }],
    applied: [{ request }],
    applyFailed: [{ request }],
    cleared: [{}],
  } satisfies Samples<BulkCategoryEvent>),
  walk("features/statements/lib/addCardMachine.ts", addCardMachine, {
    changed: [{ change: { issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" } }],
    submitted: [{}],
    added: [{}],
    addFailed: [{ error }],
  } satisfies Samples<AddCardEvent>),
  walk("features/statements/lib/renameCardMachine.ts", renameCardMachine, {
    started: [{ id: "card1" as Id<"cards">, label: "UOB" }],
    changed: [{ label: "UOB PPV" }],
    submitted: [{}],
    renamed: [{}],
    renameFailed: [{ error }],
    cancelled: [{}],
  } satisfies Samples<RenameCardEvent>),
  walk("features/mcp/lib/createKeyMachine.ts", createKeyMachine, {
    opened: [{}],
    changed: [{ change: { name: "Claude Code" } }],
    submitted: [{}],
    created: [{ key: "yaft_1" }],
    createFailed: [{ error }],
    closed: [{}],
  } satisfies Samples<CreateKeyEvent>),
  walk("features/mcp/lib/copyMachine.ts", copyMachine, {
    copied: [{}],
    copyFailed: [{}],
    expired: [{}],
  } satisfies Samples<CopyEvent>),
  walk("features/auth/lib/passkeysMachine.ts", passkeysMachine, {
    addPressed: [{ request }],
    optionsReady: [{ request, name: "Mac", options: {} as PasskeyOptions }],
    renamed: [{ name: "MacBook" }],
    submitted: [{ request }],
    promptOpened: [{ request }],
    promptCancelled: [{ error }],
    passkeyMade: [{ request }],
    added: [{ request }],
    removePressed: [{ passkey }],
    removeConfirmed: [{ request }],
    removed: [{ request }],
    signInTooOld: [{ request }],
    requestFailed: [{ request, error }],
    dialogClosed: [{}],
  } satisfies Samples<PasskeysEvent>),
  walk("lib/requestMachine.ts", requestMachine, {
    started: [{}],
    succeeded: [{}],
    failed: [{ error }],
    dismissed: [{}],
  } satisfies Samples<RequestEvent>),
];

const nameOf = (file: string) => file.match(/(\w+)Machine\.ts$/)![1];

const HEADER = `# State machines

Generated by \`npm run docs:machines\` from the machines in the code. Do not edit by hand.

Each diagram shows every event a state accepts. Any other event is refused and changes nothing, which is how a double click, a late answer or a close while saving is handled. How to write one: "State machines" in \`AGENTS.md\`.

## Kept in the database

These have few states and are read from a document, so they are plain fields. Agents see the ones marked MCP.

| What | States | Where |
| --- | --- | --- |
| API key | active, then revoked for good | \`apiKeyStatus\` in \`convex/lib/apiKeys.ts\` |
| Card-month (MCP) | missing, then imported; replacing its rows keeps it imported and sets \`replacedAt\` | \`listStatements\` in \`convex/statements.ts\` |
| Statement row (MCP) | included or excluded, both ways | \`setExcluded\` in \`convex/statements.ts\` |
| Flag on a row (MCP) | shown, then dismissed for good | \`dismissFlag\` in \`convex/statements.ts\` |
| Session replaced by "Sign in again" | in use, remembered in \`sessionStorage\`, scheduled to end, ended 5 minutes later | \`endReplacedSession\` in \`convex/passkeys.ts\` |
`;

function render() {
  const sections = MACHINES.map(({ file, about, states, initial, edges }) =>
    [
      `## ${nameOf(file)}`,
      "",
      about,
      "",
      `Code: \`${file}\``,
      "",
      "| State | Meaning |",
      "| --- | --- |",
      ...Object.entries(states).map(([state, meaning]) => `| \`${state}\` | ${meaning} |`),
      "",
      "```mermaid",
      "stateDiagram-v2",
      `  [*] --> ${initial}`,
      ...edges.map(({ edge, types }) => `  ${edge}: ${types.join(", ")}`),
      "```",
      "",
    ].join("\n"),
  );
  return [HEADER, ...sections].join("\n");
}

test("every machine in the code is walked here", () => {
  const files = ["features", "lib"].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("Machine.ts"))
      .map((file) => `${dir}/${file}`),
  );
  expect(MACHINES.map(({ file }) => file).sort()).toEqual(files.sort());
});

describe.each(MACHINES)("$file", ({ states, events, reached, edges }) => {
  test("every state can be reached", () => {
    expect(Object.keys(states).filter((state) => !reached.has(state))).toEqual([]);
  });
  test("every state can be left", () => {
    const left = new Set(
      edges.map(({ edge }) => edge.split(" --> ")).flatMap(([from, to]) => (from === to ? [] : from)),
    );
    expect(Object.keys(states).filter((state) => !left.has(state))).toEqual([]);
  });
  test("every event is accepted somewhere", () => {
    const accepted = new Set(edges.flatMap(({ types }) => types));
    expect(events.filter((type) => !accepted.has(type))).toEqual([]);
  });
});

test("docs/state-machines.md matches the machines", () => {
  const doc = render();
  if (process.env.UPDATE_MACHINE_DOCS) writeFileSync("docs/state-machines.md", doc);
  expect(readFileSync("docs/state-machines.md", "utf8")).toBe(doc);
});
