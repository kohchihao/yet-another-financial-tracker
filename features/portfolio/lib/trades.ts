// Rules for CSPX trades, shared by the web app, CSV import and MCP.

export type TradeType = "BUY" | "SELL";

export interface TradeInput {
  date: string;
  priceUSD: number;
  units: number;
  transactionCostUSD: number;
}

/** Absorbs floating-point drift, so selling everything held is never refused. */
const UNITS_TOLERANCE = 0.00001;

/** Units are kept to 4 decimals (IBKR supports fractional shares). */
export const roundUnits = (units: number) => Math.round(units * 10000) / 10000;

/** Units held: buys minus sells. */
export function computeTotalUnits(trades: { type: TradeType; units: number }[]): number {
  return trades.reduce((sum, t) => sum + (t.type === "BUY" ? t.units : -t.units), 0);
}

export const exceedsHoldings = (units: number, held: number) => units > held + UNITS_TOLERANCE;
