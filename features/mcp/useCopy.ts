"use client";

import { useEffect } from "react";
import { copyMachine } from "@/features/mcp/lib/copyMachine";
import { useMachine } from "@/hooks/useMachine";

const SHOWN_MS = 1500;

/** Copies `text`, and says for a moment whether it worked. */
export function useCopy(text: string) {
  const [state, send] = useMachine(copyMachine);

  // Every copy makes a new state, so a second click starts the time again.
  useEffect(() => {
    if (state.status === "idle") return;
    const timer = setTimeout(() => send({ type: "expired" }), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [state, send]);

  return {
    status: state.status,
    copy: async () => {
      try {
        await navigator.clipboard.writeText(text);
        send({ type: "copied" });
      } catch {
        send({ type: "copyFailed" });
      }
    },
  };
}
