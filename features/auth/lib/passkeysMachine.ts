import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { Machine } from "../../../lib/machine";

/** What the browser's "create a passkey" prompt needs. Each prompt uses its options up. */
export type PasskeyOptions = { value: FunctionReturnType<typeof api.passkeys.startAdd>; fetchedAt: number };
export type Passkey = { passkeyId: string; name: string };
/** Shown above the list. */
export type PasskeysNotice = { kind: "added"; name: string } | { kind: "error"; message: string };

export type PasskeysState =
  | { status: "idle"; notice: PasskeysNotice | null }
  | { status: "starting"; request: number }
  | { status: "naming"; name: string; options: PasskeyOptions | null; error: string | null }
  | { status: "preparing"; name: string; request: number }
  | { status: "prompting"; name: string; request: number }
  | { status: "saving"; name: string; request: number }
  | { status: "confirmingRemove"; passkey: Passkey; error: string | null }
  | { status: "removing"; passkey: Passkey; request: number }
  | { status: "signInAgain" };
export type PasskeysEvent =
  | { type: "addPressed"; request: number }
  | { type: "optionsReady"; request: number; options: PasskeyOptions; name: string }
  | { type: "renamed"; name: string }
  | { type: "submitted"; request: number }
  | { type: "promptOpened"; request: number }
  | { type: "promptCancelled"; error: string }
  | { type: "passkeyMade"; request: number }
  | { type: "added"; request: number }
  | { type: "removePressed"; passkey: Passkey }
  | { type: "removeConfirmed"; request: number }
  | { type: "removed"; request: number }
  | { type: "signInTooOld"; request: number }
  | { type: "requestFailed"; request: number; error: string }
  | { type: "dialogClosed" };

type Requested = { request: number };

/** Only the current request may answer. One the owner has moved on from is refused. */
const ifCurrent =
  <From, E>(next: (state: From, event: E) => PasskeysState) =>
  (state: From & Requested, event: E & Requested) =>
    state.request === event.request ? next(state, event) : null;

const idle = (notice: PasskeysNotice | null = null): PasskeysState => ({ status: "idle", notice });
const askToRemove = (_: unknown, { passkey }: { passkey: Passkey }): PasskeysState => ({
  status: "confirmingRemove",
  passkey,
  error: null,
});
const signInAgain = ifCurrent((): PasskeysState => ({ status: "signInAgain" }));
const backToName = ({ name }: { name: string }, { error }: { error: string }): PasskeysState => ({
  status: "naming",
  name,
  options: null,
  error,
});

export const passkeysMachine: Machine<PasskeysState, PasskeysEvent> = {
  about: "Adding and removing passkeys in Settings > Passkeys. Both need a sign-in less than 10 minutes old.",
  states: {
    idle: "The list, with no dialog. `notice` is how the last step ended.",
    starting: "Add passkey was pressed. Fetches the prompt's options first, so an old sign-in is caught here.",
    naming: "Asking for a name. `error` is why the last try failed.",
    preparing: "Continue was pressed. Fetches new options if the first ones are used up or old.",
    prompting: "The browser's own prompt is open. Cancel closes it.",
    saving: "The device has made the passkey, so it can only finish.",
    confirmingRemove: "Asking whether to remove `passkey`. `error` is why the last try failed.",
    removing: "Sent. It can't be called off, so the dialog stays until it is done.",
    signInAgain: "The sign-in is too old. Offers a new one, which reloads the page.",
  },
  initial: idle(),
  on: {
    idle: {
      addPressed: (_, { request }) => ({ status: "starting", request }),
      removePressed: askToRemove,
    },
    starting: {
      optionsReady: ifCurrent((_, { options, name }) => ({ status: "naming", name, options, error: null })),
      signInTooOld: signInAgain,
      requestFailed: ifCurrent((_, { error }) => idle({ kind: "error", message: error })),
      removePressed: askToRemove,
    },
    naming: {
      renamed: (state, { name }) => ({ ...state, name }),
      submitted: ({ name }, { request }) => ({ status: "preparing", name, request }),
      dialogClosed: () => idle(),
    },
    preparing: {
      promptOpened: ifCurrent(({ name, request }) => ({ status: "prompting", name, request })),
      signInTooOld: signInAgain,
      requestFailed: ifCurrent(backToName),
      promptCancelled: backToName,
    },
    prompting: {
      passkeyMade: ifCurrent(({ name, request }) => ({ status: "saving", name, request })),
      requestFailed: ifCurrent(backToName),
      promptCancelled: backToName,
    },
    saving: {
      added: ifCurrent(({ name }) => idle({ kind: "added", name })),
      requestFailed: ifCurrent(backToName),
    },
    confirmingRemove: {
      removeConfirmed: ({ passkey }, { request }) => ({ status: "removing", passkey, request }),
      dialogClosed: () => idle(),
    },
    removing: {
      removed: ifCurrent(() => idle()),
      signInTooOld: signInAgain,
      requestFailed: ifCurrent(({ passkey }, { error }) => ({ status: "confirmingRemove", passkey, error })),
    },
    signInAgain: { dialogClosed: () => idle() },
  },
};
