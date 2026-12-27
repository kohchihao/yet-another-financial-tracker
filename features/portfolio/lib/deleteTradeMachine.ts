import type { Machine } from "../../../lib/machine";

export type DeleteTradeState =
  { status: "closed" } | { status: "confirming"; error: string | null } | { status: "deleting" };
export type DeleteTradeEvent =
  | { type: "asked" }
  | { type: "cancelled" }
  | { type: "confirmed" }
  | { type: "deleted" }
  | { type: "deleteFailed"; error: string };

export const deleteTradeMachine: Machine<DeleteTradeState, DeleteTradeEvent> = {
  about: "Deleting one CSPX trade, after a confirmation.",
  states: {
    closed: "No dialog.",
    confirming: "Asking whether to delete. `error` is why the last try failed.",
    deleting: "Sent. It can't be called off, so Cancel is off.",
  },
  initial: { status: "closed" },
  on: {
    closed: { asked: () => ({ status: "confirming", error: null }) },
    confirming: {
      confirmed: () => ({ status: "deleting" }),
      cancelled: () => ({ status: "closed" }),
    },
    deleting: {
      deleted: () => ({ status: "closed" }),
      deleteFailed: (_, { error }) => ({ status: "confirming", error }),
    },
  },
};
