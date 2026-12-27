import type { Machine } from "./machine";

export type RequestState = { status: "idle" } | { status: "running" } | { status: "failed"; error: string };
export type RequestEvent =
  { type: "started" } | { type: "succeeded" } | { type: "failed"; error: string } | { type: "dismissed" };

const start = (): RequestState => ({ status: "running" });

export const requestMachine: Machine<RequestState, RequestEvent> = {
  about: "One request behind a button, with nothing to fill in: export, revoke, start a GitHub sign-in.",
  states: {
    idle: "Nothing is happening.",
    running: "Sent. A second click is refused.",
    failed: "It didn't work. The error shows until it is dismissed or tried again.",
  },
  initial: { status: "idle" },
  on: {
    idle: { started: start },
    running: {
      succeeded: () => ({ status: "idle" }),
      failed: (_, { error }) => ({ status: "failed", error }),
    },
    failed: { started: start, dismissed: () => ({ status: "idle" }) },
  },
};
