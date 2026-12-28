import type { Machine } from "../../../lib/machine";

export type CopyState = { status: "idle" } | { status: "copied" } | { status: "failed" };
export type CopyEvent = { type: "copied" } | { type: "copyFailed" } | { type: "expired" };

const outcomes = {
  copied: (): CopyState => ({ status: "copied" }),
  copyFailed: (): CopyState => ({ status: "failed" }),
};

export const copyMachine: Machine<CopyState, CopyEvent> = {
  about: "A copy button's icon. Each outcome shows for a moment, and a new click starts that moment again.",
  states: {
    idle: "Ready to copy.",
    copied: "A tick: the text is on the clipboard.",
    failed: "A cross: the browser refused, so select the text and copy it by hand.",
  },
  initial: { status: "idle" },
  on: {
    idle: outcomes,
    copied: { ...outcomes, expired: () => ({ status: "idle" }) },
    failed: { ...outcomes, expired: () => ({ status: "idle" }) },
  },
};
