"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { exceedsHoldings, type TradeType } from "@/features/portfolio/lib/trades";
import { todayUtc } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";

const emptyForm = () => ({ type: "BUY" as TradeType, date: todayUtc(), price: "", units: "", cost: "" });
type Form = ReturnType<typeof emptyForm>;

/** The Add Transaction form. `unitsHeld` limits a sell. */
export function useAddTrade(unitsHeld: number) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addBuy = useMutation(api.transactions.addBuyTransaction);
  const addSell = useMutation(api.transactions.addSellTransaction);

  // Text that isn't a number counts as 0.
  const units = parseFloat(form.units) || 0;
  const transactionCostUSD = parseFloat(form.cost) || 0;
  const investedCapital = (parseFloat(form.price) || 0) * units;
  const sellExceedsHoldings = form.type === "SELL" && units > 0 && exceedsHoldings(units, unitsHeld);
  const isComplete = form.date !== "" && form.price !== "" && form.units !== "";

  function reset() {
    setForm(emptyForm());
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isComplete || sellExceedsHoldings) return;
    setSubmitting(true);
    setError(null);
    try {
      const add = form.type === "BUY" ? addBuy : addSell;
      await add({
        date: form.date,
        priceUSD: parseFloat(form.price),
        units: parseFloat(form.units),
        transactionCostUSD,
      });
      setOpen(false);
      reset();
    } catch (e) {
      setError(errorMessage(e, "Failed to save transaction"));
    } finally {
      setSubmitting(false);
    }
  }

  return {
    open,
    /** Closing clears the form. */
    setOpen: (next: boolean) => {
      setOpen(next);
      if (!next) reset();
    },
    form,
    setField: <K extends keyof Form>(field: K, value: Form[K]) => setForm((f) => ({ ...f, [field]: value })),
    investedCapital,
    totalOutput: investedCapital + transactionCostUSD,
    /** Set when selling more than is held. */
    oversell: sellExceedsHoldings ? { held: unitsHeld.toFixed(4), selling: units.toFixed(4) } : null,
    error,
    submitting,
    canSubmit: !submitting && !sellExceedsHoldings && isComplete,
    submit,
  };
}
