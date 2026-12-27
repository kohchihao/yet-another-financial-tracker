"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { deleteTradeMachine } from "@/features/portfolio/lib/deleteTradeMachine";
import { useMachine } from "@/hooks/useMachine";
import { convexErrorMessage } from "@/lib/errors";

/** Deleting one trade, after a confirmation. */
export function useDeleteTrade(id: Id<"transactions">) {
  const [state, send] = useMachine(deleteTradeMachine);
  const deleteTransaction = useMutation(api.transactions.deleteTransaction);
  return {
    ask: () => void send({ type: "asked" }),
    dialog: {
      open: state.status !== "closed",
      deleting: state.status === "deleting",
      error: state.status === "confirming" ? state.error : null,
      cancel: () => void send({ type: "cancelled" }),
      confirm: async () => {
        if (!send({ type: "confirmed" })) return;
        try {
          await deleteTransaction({ id });
          send({ type: "deleted" });
        } catch (error) {
          send({ type: "deleteFailed", error: convexErrorMessage(error) });
        }
      },
    },
  };
}

export type DeleteTradeDialog = ReturnType<typeof useDeleteTrade>["dialog"];
