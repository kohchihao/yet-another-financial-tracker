import type { Machine } from "../../../lib/machine";

export type Quote = { priceUSD: number; fetchedAt: number };

export type PriceState =
  | { status: "idle"; last: null }
  | { status: "loading"; last: Quote | null }
  | { status: "ready"; last: Quote }
  | { status: "failed"; last: Quote | null; error: string };
export type PriceEvent =
  { type: "requested" } | { type: "fetched"; quote: Quote } | { type: "fetchFailed"; error: string };

const load = ({ last }: PriceState): PriceState => ({ status: "loading", last });

export const priceMachine: Machine<PriceState, PriceEvent> = {
  about: "The live CSPX.L price. `last` is the newest price fetched, which stays in use through a refresh.",
  states: {
    idle: "The page has only just opened. Shown as loading.",
    loading: "Fetching. A second refresh is refused.",
    ready: "The price is in.",
    failed: "The fetch failed. An earlier price stays in use.",
  },
  initial: { status: "idle", last: null },
  on: {
    idle: { requested: load },
    loading: {
      fetched: (_, { quote }) => ({ status: "ready", last: quote }),
      fetchFailed: ({ last }, { error }) => ({ status: "failed", last, error }),
    },
    ready: { requested: load },
    failed: { requested: load },
  },
};
