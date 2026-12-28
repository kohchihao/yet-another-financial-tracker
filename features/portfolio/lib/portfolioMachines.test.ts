import { expect, test } from "vitest";
import { createStore } from "../../../lib/machine";
import { addTradeMachine } from "./addTradeMachine";
import { deleteTradeMachine } from "./deleteTradeMachine";
import { importTradesMachine } from "./importTradesMachine";
import { priceMachine } from "./priceMachine";
import { priceOverrideMachine } from "./priceOverrideMachine";

const row = { type: "BUY" as const, date: "2026-01-15", priceUSD: 600, units: 1, transactionCostUSD: 1 };
const good = { valid: [row], errors: [] };

test("adding a trade: a failed save keeps the form, and closing clears it", () => {
  const { send, get } = createStore(addTradeMachine);
  send({ type: "opened", today: "2026-01-15" });
  send({ type: "changed", change: { price: "600" } });
  send({ type: "submitted" });
  expect(send({ type: "closed" })).toBe(false);
  send({ type: "saveFailed", error: "Offline." });
  expect(get()).toMatchObject({ status: "editing", form: { price: "600" }, error: "Offline." });
  send({ type: "closed" });
  send({ type: "opened", today: "2026-01-16" });
  expect(get()).toMatchObject({ form: { date: "2026-01-16", price: "" }, error: null });
});

test("deleting a trade: one delete is sent, and its error stays in the dialog", () => {
  const { send, get } = createStore(deleteTradeMachine);
  send({ type: "asked" });
  expect(send({ type: "confirmed" })).toBe(true);
  expect(send({ type: "confirmed" })).toBe(false);
  expect(send({ type: "cancelled" })).toBe(false);
  send({ type: "deleteFailed", error: "Offline." });
  expect(get()).toEqual({ status: "confirming", error: "Offline." });
});

test("importing: the file chosen last wins, however slowly the first one reads", () => {
  const { send, get } = createStore(importTradesMachine);
  send({ type: "opened" });
  send({ type: "fileChosen", request: 1 });
  send({ type: "fileChosen", request: 2 });
  expect(send({ type: "fileRead", request: 1, result: { valid: [row, row], errors: [] } })).toBe(false);
  send({ type: "fileRead", request: 2, result: good });
  expect(get()).toEqual({ status: "ready", rows: [row], error: null });
});

test("importing: a failed import can be tried again with the same rows", () => {
  const { send, get } = createStore(importTradesMachine);
  send({ type: "opened" });
  send({ type: "fileChosen", request: 1 });
  send({ type: "fileRead", request: 1, result: good });
  send({ type: "confirmed" });
  expect(send({ type: "fileChosen", request: 2 })).toBe(false);
  send({ type: "importFailed", error: "Offline." });
  expect(get()).toEqual({ status: "ready", rows: [row], error: "Offline." });
  expect(send({ type: "confirmed" })).toBe(true);
});

test("importing: a file with an error, or with no rows, can't be imported", () => {
  const { send, get } = createStore(importTradesMachine);
  send({ type: "opened" });
  send({ type: "fileChosen", request: 1 });
  send({ type: "fileRead", request: 1, result: { valid: [row], errors: [{ row: 3, reason: "Bad" }] } });
  expect(get()).toMatchObject({ status: "invalid", validCount: 1 });
  expect(send({ type: "confirmed" })).toBe(false);
  send({ type: "fileChosen", request: 2 });
  send({ type: "fileRead", request: 2, result: { valid: [], errors: [] } });
  expect(get()).toMatchObject({ status: "invalid", errors: [{ row: 0, reason: "File has no transactions" }] });
});

test("price: a failed refresh keeps the price it had", () => {
  const { send, get } = createStore(priceMachine);
  const quote = { priceUSD: 700, fetchedAt: 1 };
  send({ type: "requested" });
  send({ type: "fetched", quote });
  send({ type: "requested" });
  expect(get()).toEqual({ status: "loading", last: quote });
  send({ type: "fetchFailed", error: "Down." });
  expect(get()).toEqual({ status: "failed", last: quote, error: "Down." });
});

test("price override: bad text changes nothing, and an empty box goes back to the live price", () => {
  const { send, get } = createStore(priceOverrideMachine);
  send({ type: "typed", draft: "710" });
  send({ type: "applied" });
  for (const draft of ["abc", "0", "-5"]) {
    send({ type: "typed", draft });
    expect(send({ type: "applied" })).toBe(false);
    expect(get()).toEqual({ status: "overridden", draft, price: 710 });
  }
  send({ type: "typed", draft: "" });
  send({ type: "applied" });
  expect(get()).toEqual({ status: "live", draft: "" });
});

test("price override: Escape clears it, and the blur that follows doesn't bring it back", () => {
  const { send, get } = createStore(priceOverrideMachine);
  send({ type: "typed", draft: "710" });
  send({ type: "applied" });
  send({ type: "cleared" });
  send({ type: "applied" });
  expect(get()).toEqual({ status: "live", draft: "" });
});
