import type { Machine } from "../../../lib/machine";

export type CardForm = { issuer: string; product: string; last4: string; label: string };
const EMPTY_FORM: CardForm = { issuer: "", product: "", last4: "", label: "" };

export type AddCardState =
  { status: "editing"; form: CardForm; error: string | null } | { status: "saving"; form: CardForm };
export type AddCardEvent =
  | { type: "changed"; change: Partial<CardForm> }
  | { type: "submitted" }
  | { type: "added" }
  | { type: "addFailed"; error: string };

export const addCardMachine: Machine<AddCardState, AddCardEvent> = {
  about: "The Add a card form in Settings > Cards.",
  states: {
    editing: "The form can be filled in. `error` is why the last card was refused.",
    saving: "Sent. The form can't change until the answer is in.",
  },
  initial: { status: "editing", form: EMPTY_FORM, error: null },
  on: {
    editing: {
      changed: (state, { change }) => ({ ...state, form: { ...state.form, ...change } }),
      submitted: ({ form }) =>
        Object.values(form).every((value) => value.trim() !== "") ? { status: "saving", form } : null,
    },
    saving: {
      added: () => ({ status: "editing", form: EMPTY_FORM, error: null }),
      addFailed: ({ form }, { error }) => ({ status: "editing", form, error }),
    },
  },
};
