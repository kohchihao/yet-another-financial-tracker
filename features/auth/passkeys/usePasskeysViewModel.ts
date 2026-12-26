"use client";

import { startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useOauth } from "@convex-dev/auth/methods/github/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { githubFlowMessage } from "@/features/auth/lib/githubSignInError";
import {
  addPasskeyMessage,
  cleanPasskeyName,
  deviceName,
  isRecentSignInRequired,
} from "@/features/auth/lib/passkeyMessages";
import { convexErrorMessage } from "@/lib/errors";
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

  const [dialog, setDialog] = useState<"name" | "waiting" | "saving" | "again" | "remove" | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  // Fetched before the name is asked for, so an old sign-in is caught first and the
  // browser prompt opens straight from the click. Each prompt uses its options up.
  const [options, setOptions] = useState<{
    value: FunctionReturnType<typeof api.passkeys.startAdd>;
    fetchedAt: number;
  } | null>(null);
  const [name, setName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ passkeyId: string; name: string } | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // Counts requests. One that finishes after the owner has moved on must not change the dialog.
  const latestRequest = useRef(0);

  function abandonRequest() {
    latestRequest.current++;
    setBusy(false);
  }

  function closeDialog() {
    abandonRequest();
    setDialog(null);
  }

  /**
   * Runs `work`; a sign-in that is too old opens the "Sign in again" dialog instead of `onError`.
   * `work` checks `isLatest` after each wait. Errors of an abandoned request are dropped.
   */
  async function withRecentSignIn(work: (isLatest: () => boolean) => Promise<void>, onError: (error: unknown) => void) {
    const request = ++latestRequest.current;
    const isLatest = () => latestRequest.current === request;
    setBusy(true);
    try {
      await work(isLatest);
    } catch (error) {
      if (!isLatest()) return;
      if (isRecentSignInRequired(error)) {
        sessionStorage.setItem(REPLACED_SESSION_KEY, error.data.sessionId);
        setDialog("again");
      } else onError(error);
    } finally {
      if (isLatest()) setBusy(false);
    }
  }

  async function openAdd() {
    setAdded(null);
    setPageError(null);
    await withRecentSignIn(
      async (isLatest) => {
        const value = await startAdd();
        if (!isLatest()) return;
        setOptions({ value, fetchedAt: Date.now() });
        setName(deviceName(navigator.userAgent));
        setAddError(null);
        setDialog("name");
      },
      (error) => setPageError(convexErrorMessage(error)),
    );
  }

  async function submitName(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null);
    setDialog("waiting");
    await withRecentSignIn(
      async (isLatest) => {
        setOptions(null);
        const fresh = options && Date.now() - options.fetchedAt < OPTIONS_FRESH_MS;
        const optionsJSON = (fresh ? options.value : await startAdd()) as PublicKeyCredentialCreationOptionsJSON;
        if (!isLatest()) return;
        const { id, rawId, type, response } = await startRegistration({ optionsJSON });
        // Cancel can come too late to stop the device. Save the passkey anyway, so it isn't left unusable.
        if (isLatest()) setDialog("saving");
        const passkeyName = cleanPasskeyName(name);
        const result = await finishAdd({
          name: passkeyName,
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
        if (!isLatest()) return;
        if (!result.success) {
          setAddError(addPasskeyMessage(result.userError.error));
          return setDialog("name");
        }
        setAdded(passkeyName);
        setDialog(null);
      },
      (error) => {
        const code = errorName(error);
        if (addPasskeyMessage(code) === addPasskeyMessage("")) console.error("Adding a passkey failed:", error);
        setAddError(addPasskeyMessage(code));
        setDialog("name");
      },
    );
  }

  async function confirmRemove() {
    if (!removing) return;
    setRemoveError(null);
    await withRecentSignIn(
      async (isLatest) => {
        // PASSKEY_NOT_FOUND means it is already gone, for example removed in another tab.
        await removePasskey({ passkeyId: removing.passkeyId });
        if (isLatest()) setDialog(null);
      },
      (error) => setRemoveError(convexErrorMessage(error)),
    );
  }

  function closeAdd() {
    // The device has made the passkey by now, so it can only finish.
    if (dialog === "saving") return;
    if (dialog !== "waiting") return closeDialog();
    abandonRequest();
    WebAuthnAbortService.cancelCeremony();
    setAddError(addPasskeyMessage("AbortError"));
    setDialog("name");
  }

  return {
    loading: passkeys === undefined,
    passkeys: (passkeys ?? []).map(({ passkeyId, name, createdAt }) => ({
      passkeyId,
      name,
      added: `Added ${dateFormat.format(new Date(createdAt))}`,
      openRemove: () => {
        abandonRequest();
        setAdded(null);
        setPageError(null);
        setRemoveError(null);
        setRemoving({ passkeyId, name });
        setDialog("remove");
      },
    })),
    addedMessage: added && `${added} added. You can use it the next time you sign in.`,
    pageError: pageError ?? (flowError && githubFlowMessage(flowError)),
    unsupportedMessage:
      status !== "unsupported"
        ? null
        : window.location.origin === allowedOrigin
          ? "This browser doesn't support passkeys."
          : `Passkeys can only be added at ${allowedOrigin}.`,
    canAdd: status === "supported" && !busy && isAuthenticated,
    openAdd,
    add: {
      open: dialog === "name" || dialog === "waiting" || dialog === "saving",
      waiting: dialog === "waiting" || dialog === "saving",
      saving: dialog === "saving",
      name,
      setName,
      error: addError,
      submitLabel: addError ? "Try again" : "Continue",
      canSubmit: cleanPasskeyName(name) !== "",
      submit: submitName,
      close: closeAdd,
    },
    again: {
      open: dialog === "again",
      close: closeDialog,
      // The Convex connection keeps the old session until the page loads again.
      onSignedIn: () => window.location.reload(),
    },
    remove: {
      open: dialog === "remove",
      name: removing?.name ?? "",
      error: removeError,
      busy: busy || !isAuthenticated,
      // Once sent, a removal can't be called off, so the dialog stays until it is done.
      pending: busy,
      confirm: confirmRemove,
      close: () => !busy && closeDialog(),
    },
  };
}
