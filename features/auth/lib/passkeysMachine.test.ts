import { expect, test } from "vitest";
import { createStore } from "../../../lib/machine";
import { passkeysMachine, type PasskeyOptions } from "./passkeysMachine";

const options = { fetchedAt: 0 } as PasskeyOptions;
const passkey = { passkeyId: "p1", name: "Mac" };

function naming() {
  const store = createStore(passkeysMachine);
  store.send({ type: "addPressed", request: 1 });
  store.send({ type: "optionsReady", request: 1, options, name: "Mac" });
  return store;
}

test("a late start doesn't replace the remove dialog", () => {
  const { send, get } = createStore(passkeysMachine);
  send({ type: "addPressed", request: 1 });
  send({ type: "removePressed", passkey });
  expect(send({ type: "optionsReady", request: 1, options, name: "Mac" })).toBe(false);
  expect(send({ type: "signInTooOld", request: 1 })).toBe(false);
  expect(get().status).toBe("confirmingRemove");
});

test("cancelling the prompt goes back to the name, and nothing that arrives later changes that", () => {
  const { send, get } = naming();
  send({ type: "submitted", request: 2 });
  send({ type: "promptOpened", request: 2 });
  send({ type: "promptCancelled", error: "Not added." });
  const cancelled = { status: "naming", name: "Mac", options: null, error: "Not added." };
  expect(get()).toEqual(cancelled);
  expect(send({ type: "requestFailed", request: 2, error: "Late." })).toBe(false);
  expect(send({ type: "passkeyMade", request: 2 })).toBe(false);
  expect(send({ type: "added", request: 2 })).toBe(false);
  expect(get()).toEqual(cancelled);
  // A second try isn't touched by the first one either.
  send({ type: "submitted", request: 3 });
  expect(send({ type: "promptOpened", request: 2 })).toBe(false);
});

test("once the device has made the passkey, it can only finish", () => {
  const { send, get } = naming();
  send({ type: "submitted", request: 2 });
  send({ type: "promptOpened", request: 2 });
  send({ type: "passkeyMade", request: 2 });
  expect(send({ type: "promptCancelled", error: "Not added." })).toBe(false);
  expect(send({ type: "dialogClosed" })).toBe(false);
  send({ type: "added", request: 2 });
  expect(get()).toEqual({ status: "idle", notice: { kind: "added", name: "Mac" } });
});

test("a removal can't be called off, and an old sign-in asks for a new one", () => {
  const { send, get } = createStore(passkeysMachine);
  send({ type: "removePressed", passkey });
  send({ type: "removeConfirmed", request: 1 });
  expect(send({ type: "dialogClosed" })).toBe(false);
  send({ type: "requestFailed", request: 1, error: "Offline." });
  expect(get()).toEqual({ status: "confirmingRemove", passkey, error: "Offline." });
  send({ type: "removeConfirmed", request: 2 });
  send({ type: "signInTooOld", request: 2 });
  expect(get()).toEqual({ status: "signInAgain" });
});
