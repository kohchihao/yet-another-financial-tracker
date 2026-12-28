import { expect, test } from "vitest";
import type { Id } from "../../../convex/_generated/dataModel";
import { createStore } from "../../../lib/machine";
import { addCardMachine } from "./addCardMachine";
import { bulkCategoryMachine } from "./bulkCategoryMachine";
import { renameCardMachine } from "./renameCardMachine";

const [row1, row2] = ["row1", "row2"] as Id<"spendRows">[];
const [card1, card2] = ["card1", "card2"] as Id<"cards">[];

test("adding a card: needs every field, keeps them when refused, clears them when added", () => {
  const { send, get } = createStore(addCardMachine);
  const form = { issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" };
  send({ type: "changed", change: { ...form, label: " " } });
  expect(send({ type: "submitted" })).toBe(false);
  send({ type: "changed", change: { label: form.label } });
  send({ type: "submitted" });
  send({ type: "addFailed", error: "You already have it." });
  expect(get()).toEqual({ status: "editing", form, error: "You already have it." });
  send({ type: "submitted" });
  send({ type: "added" });
  expect(get()).toEqual(addCardMachine.initial);
});

test("renaming: a second card can't be started while the first is saving", () => {
  const { send, get } = createStore(renameCardMachine);
  send({ type: "started", id: card1, label: "One" });
  send({ type: "submitted" });
  expect(send({ type: "started", id: card2, label: "Two" })).toBe(false);
  send({ type: "renameFailed", error: "Too long." });
  expect(get()).toEqual({ status: "editing", id: card1, label: "One", error: "Too long." });
  expect(send({ type: "started", id: card2, label: "Two" })).toBe(true);
});

test("bulk category: unticking the last row closes the bar and keeps the category", () => {
  const { send, get } = createStore(bulkCategoryMachine);
  send({ type: "toggled", id: row1 });
  expect(send({ type: "submitted", request: 1 })).toBe(false);
  send({ type: "categoryPicked", category: "Dining" });
  send({ type: "toggled", id: row1 });
  expect(get()).toEqual({ status: "none", category: "Dining" });
});

test("bulk category: a failure keeps the ticks", () => {
  const { send, get } = createStore(bulkCategoryMachine);
  send({ type: "selected", ids: [row1, row2] });
  send({ type: "categoryPicked", category: "Dining" });
  send({ type: "submitted", request: 1 });
  expect(send({ type: "submitted", request: 2 })).toBe(false);
  send({ type: "applyFailed", request: 1 });
  expect(get()).toEqual({ status: "selecting", ids: [row1, row2], category: "Dining" });
});

test("bulk category: an answer from before a new filter leaves the new ticks alone", () => {
  const { send, get } = createStore(bulkCategoryMachine);
  send({ type: "selected", ids: [row1] });
  send({ type: "categoryPicked", category: "Dining" });
  send({ type: "submitted", request: 1 });
  send({ type: "cleared" });
  send({ type: "toggled", id: row2 });
  expect(send({ type: "applied", request: 1 })).toBe(false);
  send({ type: "submitted", request: 2 });
  expect(send({ type: "applied", request: 1 })).toBe(false);
  expect(get()).toMatchObject({ status: "applying", ids: [row2] });
});
