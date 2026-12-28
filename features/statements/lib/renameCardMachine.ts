import type { Machine } from "../../../lib/machine";
import type { Id } from "../../../convex/_generated/dataModel";

type Edit = { id: Id<"cards">; label: string };

export type RenameCardState =
  { status: "viewing" } | ({ status: "editing"; error: string | null } & Edit) | ({ status: "saving" } & Edit);
export type RenameCardEvent =
  | ({ type: "started" } & Edit)
  | { type: "changed"; label: string }
  | { type: "submitted" }
  | { type: "renamed" }
  | { type: "renameFailed"; error: string }
  | { type: "cancelled" };

const start = (_: unknown, { id, label }: Edit): RenameCardState => ({ status: "editing", id, label, error: null });

export const renameCardMachine: Machine<RenameCardState, RenameCardEvent> = {
  about: "Renaming a card in Settings > Cards, one card at a time.",
  states: {
    viewing: "No card is being renamed.",
    editing: "Card `id` shows a text box. Starting on another card drops this edit.",
    saving: "Sent. Another card can't be started until the answer is in.",
  },
  initial: { status: "viewing" },
  on: {
    viewing: { started: start },
    editing: {
      started: start,
      changed: (state, { label }) => ({ ...state, label }),
      submitted: ({ id, label }) => ({ status: "saving", id, label }),
      cancelled: () => ({ status: "viewing" }),
    },
    saving: {
      renamed: () => ({ status: "viewing" }),
      renameFailed: ({ id, label }, { error }) => ({ status: "editing", id, label, error }),
    },
  },
};
