import { ConvexError } from "convex/values";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { internal } from "../../../convex/_generated/api";
import { deriveMetrics, type PortfolioSummary } from "../../portfolio/lib/calculations";
import { monthsAgo, todayInAppTimeZone } from "../../../lib/dates";

type Transaction = FunctionReturnType<typeof internal.mcp.listTransactions>[number];

/** What the tools need, bound to the key's user by the HTTP action (convex/http.ts). */
export type TrackerBackend = {
  canWrite: boolean;
  addPurchase(
    args: Omit<FunctionArgs<typeof internal.mcp.addPurchase>, "userId">
  ): Promise<Transaction>;
  listTransactions(sinceDate?: string): Promise<Transaction[]>;
  getPortfolioSummary(): Promise<PortfolioSummary>;
  /** Live CSPX.L price in USD. */
  fetchCspxPrice(): Promise<number>;
};

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

function summarise(transactions: Transaction[]) {
  const buys = transactions.filter((t) => t.type === "BUY");
  const sells = transactions.filter((t) => t.type === "SELL");
  const sum = (rows: Transaction[], pick: (t: Transaction) => number) =>
    rows.reduce((acc, t) => acc + pick(t), 0);
  return {
    count: transactions.length,
    buyCount: buys.length,
    sellCount: sells.length,
    unitsBought: round(sum(buys, (t) => t.units), 4),
    unitsSold: round(sum(sells, (t) => t.units), 4),
    netUnits: round(sum(buys, (t) => t.units) - sum(sells, (t) => t.units), 4),
    totalBuyCapitalOutputUSD: round(sum(buys, (t) => t.totalCapitalOutputUSD), 2),
    totalSellProceedsUSD: round(sum(sells, (t) => t.investedCapitalUSD), 2),
    totalFeesUSD: round(sum(transactions, (t) => t.transactionCostUSD), 2),
  };
}

/** Ratio (0.1234) → percentage rounded to 2dp (12.34). */
const pct = (ratio: number) => round(ratio * 100, 2);

export function jsonResult(data: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/** Refusal for write tools called with a read-only key. */
export function readOnlyResult(action: string) {
  return errorResult(
    new ConvexError(`This API key is read-only. Create a write key under AI access to ${action}.`)
  );
}

/** Converts Convex errors into an MCP tool error the model can read and act on. */
export function errorResult(error: unknown) {
  const message =
    error instanceof ConvexError
      ? String(error.data)
      : "Something went wrong talking to the tracker backend.";
  if (!(error instanceof ConvexError)) console.error("[mcp] tool error", error);
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .describe("Trade date in YYYY-MM-DD (Singapore time).");

export function registerTrackerTools(server: McpServer, backend: TrackerBackend): void {
  server.registerTool(
    "add_purchase",
    {
      title: "Add CSPX purchase",
      description:
        "Record a BUY of CSPX (iShares Core S&P 500 UCITS ETF, USD) in the tracker. " +
        "All amounts are in USD. Invested capital and total outlay are derived " +
        "server-side. Returns the stored transaction.",
      inputSchema: z.object({
        date: isoDate,
        priceUSD: z.number().positive().describe("Price per unit in USD."),
        units: z
          .number()
          .positive()
          .describe("Units bought. Fractional units allowed (rounded to 4dp)."),
        transactionCostUSD: z
          .number()
          .min(0)
          .describe("Broker fee for this trade in USD (0 if none)."),
        allowDuplicate: z
          .boolean()
          .optional()
          .describe(
            "Set true only to intentionally record a second identical purchase " +
              "within a minute of the first."
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      if (!backend.canWrite) return readOnlyResult("record purchases");
      try {
        const transaction = await backend.addPurchase(args);
        return jsonResult({ transaction });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "list_transactions",
    {
      title: "List all transactions",
      description:
        "Load every recorded CSPX transaction — BUYs and SELLs — latest first, " +
        "with a summary of totals.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const transactions = await backend.listTransactions();
        return jsonResult({ summary: summarise(transactions), transactions });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_portfolio_summary",
    {
      title: "Get portfolio summary",
      description:
        "Current CSPX position: units held, invested capital (cost of shares), " +
        "total capital output (cost incl. fees), fees paid and average cost per " +
        "unit. Also returns market value and returns at the live CSPX.L price " +
        "(or `priceUSD` if given). These are the same figures as the dashboard. " +
        "Percentages are already ×100 (12.34 means 12.34%). All amounts are USD.",
      inputSchema: z.object({
        priceUSD: z
          .number()
          .positive()
          .optional()
          .describe(
            "Price per unit to value the position at. Omit to use the live price."
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ priceUSD }) => {
      try {
        const summary = await backend.getPortfolioSummary();
        const holdings = {
          units: round(summary.totalUnits, 4),
          investedCapitalUSD: round(summary.totalInvestedCapital, 2),
          totalCapitalOutputUSD: round(summary.totalCapitalOutput, 2),
          totalFeesUSD: round(summary.totalTransactionCost, 2),
        };

        let price: { priceUSD: number; source: "live" | "provided" };
        if (priceUSD !== undefined) {
          price = { priceUSD, source: "provided" };
        } else {
          try {
            price = { priceUSD: await backend.fetchCspxPrice(), source: "live" };
          } catch (error) {
            console.error("[mcp] price fetch failed", error);
            return jsonResult({
              holdings,
              price: null,
              performance: null,
              note:
                "Live price unavailable. Call again with priceUSD to get " +
                "market value and returns.",
            });
          }
        }

        const m = deriveMetrics(summary, price.priceUSD);
        return jsonResult({
          holdings: {
            ...holdings,
            avgCostPerUnitUSD: round(m.avgCostPerUnit, 4),
            avgCostPerUnitWithFeesUSD: round(m.avgCostPerUnitWithFees, 4),
          },
          price: { ...price, asOf: new Date().toISOString() },
          performance: {
            marketValueUSD: round(m.marketValue, 2),
            // Market value vs. cost including fees — the dashboard's headline gain.
            gainLossUSD: round(m.capitalGainLoss, 2),
            gainLossPct: pct(m.capitalGainLossPct),
            // Market value vs. cost of shares only, ignoring fees.
            returnOnInvestedCapitalUSD: round(m.roic, 2),
            returnOnInvestedCapitalPct: pct(m.roicPct),
          },
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "list_recent_transactions",
    {
      title: "List recent transactions",
      description:
        "Load CSPX transactions — BUYs and SELLs — from the last N months " +
        "(default 6, counted back from today in Singapore time), latest first, " +
        "with a summary of totals for that window.",
      inputSchema: z.object({
        months: z
          .number()
          .int()
          .min(1)
          .max(120)
          .optional()
          .describe("How many months back to include. Defaults to 6."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ months = 6 }) => {
      try {
        const today = todayInAppTimeZone();
        const since = monthsAgo(today, months);
        const transactions = await backend.listTransactions(since);
        return jsonResult({
          range: { from: since, to: today, months },
          summary: summarise(transactions),
          transactions,
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );
}
