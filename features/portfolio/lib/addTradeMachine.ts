import type { Machine } from "../../../lib/machine";
import type { TradeType } from "./trades";

/** What is typed in the form. Numbers stay text until they are sent. */
export type TradeForm = { type: TradeType; date: string; price: string; units: string; cost: string };

export const emptyTradeForm = (date: string): TradeForm => ({ type: "BUY", date, price: "", units: "", cost: "" });

export type AddTradeState =
  | { status: "closed" }
  | { status: "editing"; form: TradeForm; error: string | null }
  | { status: "saving"; form: TradeForm };
export type AddTradeEvent =
  | { type: "opened"; today: string }
  | { type: "changed"; change: Partial<TradeForm> }
  | { type: "submitted" }
  | { type: "saved" }
  | { type: "saveFailed"; error: string }
  | { type: "closed" };

export const addTradeMachine: Machine<AddTradeState, AddTradeEvent> = {
  about: "The Add Transaction sheet on the CSPX dashboard.",
  states: {
    closed: "No sheet. Opening it always starts from an empty form.",
    editing: "The form can be filled in. `error` is why the last save failed.",
    saving: "Sent. The sheet stays until the answer is in, so an error is always seen.",
  },
  initial: { status: "closed" },
  on: {
    closed: { opened: (_, { today }) => ({ status: "editing", form: emptyTradeForm(today), error: null }) },
    editing: {
      changed: (state, { change }) => ({ ...state, form: { ...state.form, ...change } }),
      submitted: ({ form }) => ({ status: "saving", form }),
      closed: () => ({ status: "closed" }),
    },
    saving: {
      saved: () => ({ status: "closed" }),
      saveFailed: ({ form }, { error }) => ({ status: "editing", form, error }),
    },
  },
};
