"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { addTradeMachine, emptyTradeForm, type TradeForm } from "@/features/portfolio/lib/addTradeMachine";
import { exceedsHoldings } from "@/features/portfolio/lib/trades";
import { useLastDefined } from "@/hooks/useLastDefined";
import { useMachine } from "@/hooks/useMachine";
import { todayUtc } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";

/** The Add Transaction form. `unitsHeld` limits a sell; null means the trades haven't loaded, so only the server checks. */
export function useAddTrade(unitsHeld: number | null) {
  const [state, send] = useMachine(addTradeMachine);
  const addBuy = useMutation(api.transactions.addBuyTransaction);
  const addSell = useMutation(api.transactions.addSellTransaction);

  // While the sheet slides out it still shows what was typed.
  const shown = useLastDefined(state.status === "closed" ? undefined : state);
  const form = shown?.form ?? emptyTradeForm("");

  // Text that isn't a number counts as 0.
  const units = parseFloat(form.units) || 0;
  const transactionCostUSD = parseFloat(form.cost) || 0;
  const investedCapital = (parseFloat(form.price) || 0) * units;
  const oversell =
    form.type === "SELL" && units > 0 && unitsHeld !== null && exceedsHoldings(units, unitsHeld)
      ? { held: unitsHeld.toFixed(4), selling: units.toFixed(4) }
      : null;
  const isComplete = form.date !== "" && form.price !== "" && form.units !== "";
  const canSubmit = state.status === "editing" && isComplete && !oversell;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || !send({ type: "submitted" })) return;
    try {
      const add = form.type === "BUY" ? addBuy : addSell;
      await add({
        date: form.date,
        priceUSD: parseFloat(form.price),
        units: parseFloat(form.units),
        transactionCostUSD,
      });
      send({ type: "saved" });
    } catch (e) {
      send({ type: "saveFailed", error: errorMessage(e, "Failed to save transaction") });
    }
  }

  return {
    open: state.status !== "closed",
    setOpen: (next: boolean) => void send(next ? { type: "opened", today: todayUtc() } : { type: "closed" }),
    form,
    setField: <K extends keyof TradeForm>(field: K, value: TradeForm[K]) =>
      void send({ type: "changed", change: { [field]: value } }),
    investedCapital,
    totalOutput: investedCapital + transactionCostUSD,
    /** Set when selling more than is held. */
    oversell,
    error: shown?.status === "editing" ? shown.error : null,
    submitting: shown?.status === "saving",
    canSubmit,
    submit,
  };
}
