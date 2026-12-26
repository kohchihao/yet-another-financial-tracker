"use client";

import { startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useOauth } from "@convex-dev/auth/methods/github/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { githubFlowMessage } from "@/features/auth/lib/githubSignInError";
import { addPasskeyMessage, deviceName, isRecentSignInRequired } from "@/features/auth/lib/passkeyMessages";
import { convexErrorMessage } from "@/lib/errors";
import { usePasskeySupport } from "./usePasskeySupport";

export type PasskeysView = ReturnType<typeof usePasskeysViewModel>;

const dateFormat = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric" });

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

  const [dialog, setDialog] = useState<"name" | "waiting" | "again" | "remove" | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  // Fetched before the name is asked for, so an old sign-in is caught first and the
  // browser prompt opens straight from the click. Each prompt uses its options up.
  const [options, setOptions] = useState<FunctionReturnType<typeof api.passkeys.startAdd> | null>(null);
  const [name, setName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ passkeyId: string; name: string } | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  /** Runs `work`; a sign-in that is too old opens the "Sign in again" dialog instead of `onError`. */
  async function withRecentSignIn(work: () => Promise<void>, onError: (error: unknown) => void) {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      if (isRecentSignInRequired(error)) setDialog("again");
      else onError(error);
    } finally {
      setBusy(false);
    }
  }

  async function openAdd() {
    setAdded(null);
    setPageError(null);
    await withRecentSignIn(
      async () => {
        setOptions(await startAdd());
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
      async () => {
        const optionsJSON = (options ?? (await startAdd())) as PublicKeyCredentialCreationOptionsJSON;
        setOptions(null);
        const { id, rawId, type, response } = await startRegistration({ optionsJSON });
        const result = await finishAdd({
          name,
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
        if (!result.success) {
          setAddError(addPasskeyMessage(result.userError.error));
          return setDialog("name");
        }
        setAdded(name.trim());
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
      async () => {
        // PASSKEY_NOT_FOUND means it is already gone, for example removed in another tab.
        await removePasskey({ passkeyId: removing.passkeyId });
        setDialog(null);
      },
      (error) => setRemoveError(convexErrorMessage(error)),
    );
  }

  return {
    loading: passkeys === undefined,
    passkeys: (passkeys ?? []).map(({ passkeyId, name, createdAt }) => ({
      passkeyId,
      name,
      added: `Added ${dateFormat.format(new Date(createdAt))}`,
      openRemove: () => {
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
      open: dialog === "name" || dialog === "waiting",
      waiting: dialog === "waiting",
      name,
      setName,
      error: addError,
      submitLabel: addError ? "Try again" : "Continue",
      canSubmit: name.trim() !== "",
      submit: submitName,
      /** Closing during the browser prompt cancels it, which reports back as "Not added". */
      close: () => (dialog === "waiting" ? WebAuthnAbortService.cancelCeremony() : setDialog(null)),
    },
    again: {
      open: dialog === "again",
      close: () => setDialog(null),
      // The Convex connection keeps the old session until the page loads again.
      onSignedIn: () => window.location.reload(),
    },
    remove: {
      open: dialog === "remove",
      name: removing?.name ?? "",
      error: removeError,
      busy: busy || !isAuthenticated,
      confirm: confirmRemove,
      close: () => setDialog(null),
    },
  };
}
