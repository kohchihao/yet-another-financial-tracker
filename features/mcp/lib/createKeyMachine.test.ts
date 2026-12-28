import { expect, test } from "vitest";
import { createStore } from "../../../lib/machine";
import { createKeyMachine } from "./createKeyMachine";

test("a key can't be missed: the dialog stays open until it shows, then forgets it on close", () => {
  const { send, get } = createStore(createKeyMachine);
  send({ type: "opened" });
  expect(send({ type: "submitted" })).toBe(false);
  send({ type: "changed", change: { name: "Agent", scope: "read" } });
  send({ type: "submitted" });
  expect(send({ type: "closed" })).toBe(false);
  send({ type: "created", key: "yaft_1" });
  expect(get()).toEqual({ status: "created", key: "yaft_1" });
  send({ type: "closed" });
  send({ type: "opened" });
  expect(get()).toEqual({ status: "naming", name: "", scope: "write", error: null });
});

test("a failed try keeps the name and access", () => {
  const { send, get } = createStore(createKeyMachine);
  send({ type: "opened" });
  send({ type: "changed", change: { name: "Agent", scope: "read" } });
  send({ type: "submitted" });
  send({ type: "createFailed", error: "Offline." });
  expect(get()).toEqual({ status: "naming", name: "Agent", scope: "read", error: "Offline." });
});
