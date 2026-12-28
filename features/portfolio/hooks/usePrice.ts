"use client";

import { useAction } from "convex/react";
import { useCallback, useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { priceMachine } from "@/features/portfolio/lib/priceMachine";
import { priceOverrideMachine } from "@/features/portfolio/lib/priceOverrideMachine";
import { useMachine } from "@/hooks/useMachine";
import { errorMessage } from "@/lib/errors";

export type PriceView = ReturnType<typeof usePrice>;

/** The live price, and the one typed over it. */
export function usePrice() {
  const [price, sendPrice] = useMachine(priceMachine);
  const [override, sendOverride] = useMachine(priceOverrideMachine);
  const fetchPrice = useAction(api.prices.fetchCspxPrice);

  const refresh = useCallback(async () => {
    if (!sendPrice({ type: "requested" })) return;
    try {
      const { priceUSD, fetchedAt } = await fetchPrice({});
      sendPrice({ type: "fetched", quote: { priceUSD, fetchedAt } });
    } catch (e) {
      sendPrice({ type: "fetchFailed", error: errorMessage(e, "Failed to fetch price") });
    }
  }, [fetchPrice, sendPrice]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const isOverridden = override.status === "overridden";
  return {
    /** The price every figure uses. Null until one is known. */
    effectivePrice: isOverridden ? override.price : (price.last?.priceUSD ?? null),
    fetchedAt: price.last?.fetchedAt ?? null,
    isLoading: price.status === "idle" || price.status === "loading",
    error: price.status === "failed" ? price.error : null,
    refresh,
    override: {
      isActive: isOverridden,
      draft: override.draft,
      type: (draft: string) => void sendOverride({ type: "typed", draft }),
      apply: () => void sendOverride({ type: "applied" }),
      clear: () => void sendOverride({ type: "cleared" }),
    },
  };
}
