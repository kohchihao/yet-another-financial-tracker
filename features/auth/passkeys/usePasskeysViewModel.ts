"use client";

import { startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useOauth } from "@convex-dev/auth/methods/github/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { githubFlowMessage } from "@/features/auth/lib/githubSignInError";
import {
  addPasskeyMessage,
  cleanPasskeyName,
  deviceName,
  isRecentSignInRequired,
} from "@/features/auth/lib/passkeyMessages";
import { passkeysMachine, type PasskeysState } from "@/features/auth/lib/passkeysMachine";
import { useLastDefined } from "@/hooks/useLastDefined";
import { useMachine } from "@/hooks/useMachine";
import { convexErrorMessage } from "@/lib/errors";
import { newRequestId } from "@/lib/machine";
import { usePasskeySupport } from "./usePasskeySupport";

export type PasskeysView = ReturnType<typeof usePasskeysViewModel>;

const dateFormat = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric" });

// The challenge lasts 10 minutes and the browser prompt up to 9, so older options could run out
// mid-prompt. The device would then keep a passkey that the server refused.
const OPTIONS_FRESH_MS = 60_000;

/** Holds the session that "Sign in again" replaces, because GitHub sign-in leaves the page. */
const REPLACED_SESSION_KEY = "replacedSessionId";

/** The browser's error for a failed prompt, whichever library wrapped it. */
const errorName = (error: unknown) => (error instanceof Error || error instanceof DOMException ? error.name : "");

type AddState = Extract<PasskeysState, { status: "naming" | "preparing" | "prompting" | "saving" }>;
type RemoveState = Extract<PasskeysState, { status: "confirmingRemove" | "removing" }>;

const isAdding = (state: PasskeysState): state is AddState =>
  ["naming", "preparing", "prompting", "saving"].includes(state.status);
const isRemoving = (state: PasskeysState): state is RemoveState =>
  state.status === "confirmingRemove" || state.status === "removing";

/** What adding a passkey failed with, for the owner. */
function addErrorMessage(error: unknown) {
  const code = errorName(error);
  if (addPasskeyMessage(code) === addPasskeyMessage("")) console.error("Adding a passkey failed:", error);
  return addPasskeyMessage(code);
}

export function usePasskeysViewModel() {
  // A GitHub sign-in that comes back to this page swaps the session while the page is open. The
  // Convex connection has no user until that finishes, so the list waits and adding is off.
  const { isAuthenticated } = useConvexAuth();
  const passkeys = useQuery(api.passkeys.list, isAuthenticated ? {} : "skip");
  const { status, allowedOrigin } = usePasskeySupport();
  const { flowError } = useOauth();
  const startAdd = useMutation(api.passkeys.startAdd);
  const finishAdd = useMutation(api.passkeys.finishAdd);
  const removePasskey = useMutation(api.passkeys.remove);
  const endReplacedSession = useMutation(api.passkeys.endReplacedSession);

  // Runs when the page loads and again once a GitHub sign-in has swapped the session.
  useEffect(() => {
    const sessionId = sessionStorage.getItem(REPLACED_SESSION_KEY);
    if (!isAuthenticated || !sessionId) return;
    endReplacedSession({ sessionId }).then(
      (settled) => settled && sessionStorage.removeItem(REPLACED_SESSION_KEY),
      (error) => console.error("Ending the replaced session failed:", error),
    );
  }, [isAuthenticated, endReplacedSession]);

  // Fetching the options before asking for a name catches an old sign-in first, and lets the browser
  // prompt open straight from the click.
  const [state, send] = useMachine(passkeysMachine);
  // While a dialog fades out it still shows its last content.
  const add = useLastDefined(isAdding(state) ? state : undefined);
  const removal = useLastDefined(isRemoving(state) ? state : undefined);

  /** Ends `request` with its error. One that the owner has moved on from is refused, and nothing changes. */
  function fail(request: number, error: unknown, toMessage: (error: unknown) => string) {
    if (isRecentSignInRequired(error) && send({ type: "signInTooOld", request })) {
      sessionStorage.setItem(REPLACED_SESSION_KEY, error.data.sessionId);
      return;
    }
    send({ type: "requestFailed", request, error: toMessage(error) });
  }

  async function openAdd() {
    const request = newRequestId();
    if (!send({ type: "addPressed", request })) return;
    try {
      const value = await startAdd();
      const options = { value, fetchedAt: Date.now() };
      send({ type: "optionsReady", request, options, name: deviceName(navigator.userAgent) });
    } catch (error) {
      fail(request, error, convexErrorMessage);
    }
  }

  async function submitName(e: React.FormEvent) {
    e.preventDefault();
    if (state.status !== "naming") return;
    const { name, options } = state;
    const request = newRequestId();
    if (!send({ type: "submitted", request })) return;
    try {
      const fresh = options && Date.now() - options.fetchedAt < OPTIONS_FRESH_MS;
      const optionsJSON = (fresh ? options.value : await startAdd()) as PublicKeyCredentialCreationOptionsJSON;
      if (!send({ type: "promptOpened", request })) return;
      const { id, rawId, type, response } = await startRegistration({ optionsJSON });
      // Cancel can come too late to stop the device: this is then refused. Save the passkey anyway, so
      // it isn't left unusable.
      send({ type: "passkeyMade", request });
      const result = await finishAdd({
        name: cleanPasskeyName(name),
        // Only the fields the passkey component accepts.
        response: {
          id,
          rawId,
          type,
          clientExtensionResults: {},
          response: {
            clientDataJSON: response.clientDataJSON,
            attestationObject: response.attestationObject,
            transports: response.transports,
          },
        },
      });
      if (result.success) send({ type: "added", request });
      else send({ type: "requestFailed", request, error: addPasskeyMessage(result.userError.error) });
    } catch (error) {
      fail(request, error, addErrorMessage);
    }
  }

  async function confirmRemove() {
    if (state.status !== "confirmingRemove") return;
    const { passkeyId } = state.passkey;
    const request = newRequestId();
    if (!send({ type: "removeConfirmed", request })) return;
    try {
      // PASSKEY_NOT_FOUND means it is already gone, for example removed in another tab.
      await removePasskey({ passkeyId });
      send({ type: "removed", request });
    } catch (error) {
      fail(request, error, convexErrorMessage);
    }
  }

  const closeDialog = () => void send({ type: "dialogClosed" });

  function closeAdd() {
    // Refused unless the browser is being waited for.
    if (send({ type: "promptCancelled", error: addPasskeyMessage("AbortError") }))
      WebAuthnAbortService.cancelCeremony();
    else closeDialog();
  }

  const notice = state.status === "idle" ? state.notice : null;
  const addError = add?.status === "naming" ? add.error : null;

  return {
    loading: passkeys === undefined,
    passkeys: (passkeys ?? []).map(({ passkeyId, name, createdAt }) => ({
      passkeyId,
      name,
      added: `Added ${dateFormat.format(new Date(createdAt))}`,
      openRemove: () => void send({ type: "removePressed", passkey: { passkeyId, name } }),
    })),
    addedMessage:
      notice?.kind === "added"
        ? `${cleanPasskeyName(notice.name)} added. You can use it the next time you sign in.`
        : null,
    pageError: notice?.kind === "error" ? notice.message : flowError && githubFlowMessage(flowError),
    unsupportedMessage:
      status !== "unsupported"
        ? null
        : window.location.origin === allowedOrigin
          ? "This browser doesn't support passkeys."
          : `Passkeys can only be added at ${allowedOrigin}.`,
    canAdd: status === "supported" && !("request" in state) && isAuthenticated,
    openAdd,
    add: {
      open: isAdding(state),
      waiting: add !== undefined && add.status !== "naming",
      saving: add?.status === "saving",
      name: add?.name ?? "",
      setName: (name: string) => void send({ type: "renamed", name }),
      error: addError,
      submitLabel: addError ? "Try again" : "Continue",
      canSubmit: cleanPasskeyName(add?.name ?? "") !== "",
      submit: submitName,
      close: closeAdd,
    },
    again: {
      open: state.status === "signInAgain",
      close: closeDialog,
      // The Convex connection keeps the old session until the page loads again.
      onSignedIn: () => window.location.reload(),
    },
    remove: {
      open: isRemoving(state),
      name: removal?.passkey.name ?? "",
      error: removal?.status === "confirmingRemove" ? removal.error : null,
      busy: removal?.status === "removing" || !isAuthenticated,
      // Once sent, a removal can't be called off, so the dialog stays until it is done.
      pending: removal?.status === "removing",
      confirm: confirmRemove,
      close: closeDialog,
    },
  };
}
