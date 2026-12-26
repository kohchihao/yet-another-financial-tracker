"use client";

import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

export const canUsePasskeys = () => browserSupportsWebAuthn() && window.isSecureContext;

/** Whether passkeys work on this page, which needs the passkey origin and a browser that supports them. */
export function usePasskeySupport(): { status: "loading" | "supported" | "unsupported"; allowedOrigin?: string } {
  const allowedOrigin = useQuery(api.passkeys.allowedOrigin);
  if (allowedOrigin === undefined) return { status: "loading" };
  const supported = window.location.origin === allowedOrigin && canUsePasskeys();
  return { status: supported ? "supported" : "unsupported", allowedOrigin };
}
