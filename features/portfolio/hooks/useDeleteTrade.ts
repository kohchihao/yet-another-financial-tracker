"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Deleting one trade, after a confirmation. */
export function useDeleteTrade(id: Id<"transactions">) {
  const [confirming, setConfirming] = useState(false);
  const deleteTransaction = useMutation(api.transactions.deleteTransaction);
  return {
    confirming,
    ask: () => setConfirming(true),
    cancel: () => setConfirming(false),
    confirm: async () => {
      await deleteTransaction({ id });
      setConfirming(false);
    },
  };
}
