"use node";

import { action, internalAction } from "./_generated/server";
import YahooFinance from "yahoo-finance2";
import { requireUserInAction } from "./lib/session";

async function quoteCspx() {
  const quote = await new YahooFinance().quote("CSPX.L");
  if (!quote.regularMarketPrice) {
    throw new Error("Failed to fetch CSPX price from Yahoo Finance");
  }
  return { priceUSD: quote.regularMarketPrice, currency: quote.currency ?? "USD" };
}

export const fetchCspxPrice = action({
  args: {},
  handler: async (ctx): Promise<{ priceUSD: number; currency: string; fetchedAt: number }> => {
    await requireUserInAction(ctx);
    return { ...(await quoteCspx()), fetchedAt: Date.now() };
  },
});

/** Live CSPX.L price for the MCP HTTP action, which has no Convex Auth session. */
export const cspxPrice = internalAction({
  args: {},
  handler: async (): Promise<number> => (await quoteCspx()).priceUSD,
});
