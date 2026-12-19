"use node";

import { action, internalAction } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import YahooFinance from "yahoo-finance2";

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
    // auth 2.0.0 types runQuery from convex 1.48; 1.50's action runQuery differs. Documented as supported in actions. Remove when @convex-dev/auth fixes the type.
    const userId = await getAuthUserId(
      ctx as unknown as Parameters<typeof getAuthUserId>[0],
    );
    if (!userId) throw new Error("Unauthenticated");
    return { ...(await quoteCspx()), fetchedAt: Date.now() };
  },
});

/** Live CSPX.L price for the MCP HTTP action, which has no Convex Auth session. */
export const cspxPrice = internalAction({
  args: {},
  handler: async (): Promise<number> => (await quoteCspx()).priceUSD,
});
