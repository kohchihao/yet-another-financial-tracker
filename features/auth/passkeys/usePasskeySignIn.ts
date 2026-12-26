"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { createUsernamePasskeyHooks } from "@convex-dev/auth/methods/username-passkey/react-custom";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { passkeySignInMessage } from "@/features/auth/lib/passkeyMessages";
import { canUsePasskeys, usePasskeySupport } from "./usePasskeySupport";

// The library's ready-made hook also starts passkey autofill whenever it is on the page.
// There is no username field to fill here, so this one leaves autofill out.
const { useSignInWithUsernamePasskey } = createUsernamePasskeyHooks({
  isSupported: canUsePasskeys,
  register: async (options) => ({
    success: true,
    response: await startRegistration({ optionsJSON: options as PublicKeyCredentialCreationOptionsJSON }),
  }),
  authenticate: async (options) => ({
    success: true,
    response: await startAuthentication({ optionsJSON: options as PublicKeyCredentialRequestOptionsJSON }),
  }),
});

const signInApi = {
  startSignInWithUsernamePasskey: api.passkeys.startSignIn,
  startAutofillSignInWithUsernamePasskey: api.auth.startAutofillSignInWithUsernamePasskey,
  finishSignInWithUsernamePasskey: api.auth.finishSignInWithUsernamePasskey,
  finishSignUpWithUsernamePasskey: api.auth.finishSignUpWithUsernamePasskey,
};

/** The "Sign in with a passkey" button. `onSignedIn` runs once the new session is stored. */
export function usePasskeySignIn(onSignedIn?: () => void) {
  const { status } = usePasskeySupport();
  const { signIn, pending } = useSignInWithUsernamePasskey(signInApi);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setError(null);
    const result = await signIn({ username: "" });
    if (result.status === "complete") onSignedIn?.();
    else setError(passkeySignInMessage(result.userError));
  }

  return {
    hidden: status === "unsupported",
    disabled: status !== "supported" || pending,
    label: pending ? "Waiting for your browser…" : "Sign in with a passkey",
    error,
    start,
  };
}
