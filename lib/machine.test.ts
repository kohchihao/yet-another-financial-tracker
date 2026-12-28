import { expect, test, vi } from "vitest";
import { createStore, newRequestId } from "./machine";
import { requestMachine } from "./requestMachine";

test("a store takes the events its state lists and refuses the rest", () => {
  const store = createStore(requestMachine);
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);

  expect(store.send({ type: "succeeded" })).toBe(false);
  expect(listener).not.toHaveBeenCalled();

  // The new state is there at once, so the second of two quick clicks is refused.
  expect(store.send({ type: "started" })).toBe(true);
  expect(store.send({ type: "started" })).toBe(false);
  expect(store.get()).toEqual({ status: "running" });
  expect(listener).toHaveBeenCalledTimes(1);

  unsubscribe();
  store.send({ type: "failed", error: "No." });
  expect(store.get()).toEqual({ status: "failed", error: "No." });
  expect(listener).toHaveBeenCalledTimes(1);
});

test("stores of one machine don't share state", () => {
  const [a, b] = [createStore(requestMachine), createStore(requestMachine)];
  a.send({ type: "started" });
  expect(b.get()).toEqual({ status: "idle" });
});

test("request ids are never reused", () => {
  expect(newRequestId()).not.toBe(newRequestId());
});
