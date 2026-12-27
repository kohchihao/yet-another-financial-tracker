import type { Machine } from "../../../lib/machine";

/** `draft` is the text in the box, which may not be applied yet. */
export type PriceOverrideState =
  { status: "live"; draft: string } | { status: "overridden"; draft: string; price: number };
export type PriceOverrideEvent = { type: "typed"; draft: string } | { type: "applied" } | { type: "cleared" };

/** A price above 0 is used, an empty box goes back to the live price, and anything else is refused. */
function apply({ draft }: PriceOverrideState): PriceOverrideState | null {
  if (draft === "") return { status: "live", draft };
  const price = parseFloat(draft);
  return price > 0 ? { status: "overridden", draft, price } : null;
}

const clear = (): PriceOverrideState => ({ status: "live", draft: "" });

export const priceOverrideMachine: Machine<PriceOverrideState, PriceOverrideEvent> = {
  about: "The price typed by hand on the CSPX dashboard, used instead of the live one.",
  states: {
    live: "Figures use the live price.",
    overridden: "Figures use `price`.",
  },
  initial: { status: "live", draft: "" },
  on: {
    live: { typed: (state, { draft }) => ({ ...state, draft }), applied: apply, cleared: clear },
    overridden: { typed: (state, { draft }) => ({ ...state, draft }), applied: apply, cleared: clear },
  },
};
