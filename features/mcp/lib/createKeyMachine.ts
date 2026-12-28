import type { Machine } from "../../../lib/machine";

export type KeyScope = "read" | "write";
type Fields = { name: string; scope: KeyScope };

export type CreateKeyState =
  | { status: "closed" }
  | ({ status: "naming"; error: string | null } & Fields)
  | ({ status: "creating" } & Fields)
  | { status: "created"; key: string };
export type CreateKeyEvent =
  | { type: "opened" }
  | { type: "changed"; change: Partial<Fields> }
  | { type: "submitted" }
  | { type: "created"; key: string }
  | { type: "createFailed"; error: string }
  | { type: "closed" };

export const createKeyMachine: Machine<CreateKeyState, CreateKeyEvent> = {
  about: "Creating an API key in the AI access dialog.",
  states: {
    closed: "No dialog. A key that was shown is gone.",
    naming: "Choosing a name and access. `error` is why the last try failed.",
    creating: "Sent. The dialog stays, because the key can only be shown once.",
    created: "Showing the new key, until the dialog closes.",
  },
  initial: { status: "closed" },
  on: {
    closed: { opened: () => ({ status: "naming", name: "", scope: "write", error: null }) },
    naming: {
      changed: (state, { change }) => ({ ...state, ...change }),
      submitted: ({ name, scope }) => (name.trim() === "" ? null : { status: "creating", name, scope }),
      closed: () => ({ status: "closed" }),
    },
    creating: {
      created: (_, { key }) => ({ status: "created", key }),
      createFailed: ({ name, scope }, { error }) => ({ status: "naming", name, scope, error }),
    },
    created: { closed: () => ({ status: "closed" }) },
  },
};
