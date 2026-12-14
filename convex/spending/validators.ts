import { v, type Infer } from "convex/values";

/**
 * Shared validators for the statement spending tables.
 *
 * Kept apart from the CSPX `transactions` table. Every new table uses
 * `userId: v.id("users")` and amounts in integer SGD cents.
 */

export const sourceKind = v.union(
  v.literal("credit_card"),
  v.literal("bank_account"),
  v.literal("cash"),
);

export const paymentMethod = v.union(
  v.literal("card"),
  v.literal("paynow"),
  v.literal("giro"),
  v.literal("transfer"),
  v.literal("cash"),
  v.literal("other"),
);

export const txnType = v.union(
  v.literal("purchase"),
  v.literal("refund"),
  v.literal("fee"), // includes FX fees
  v.literal("interest"),
  v.literal("cashback"),
  v.literal("bill_payment"), // paying the card itself: excluded from totals
  v.literal("own_transfer"), // between own accounts: excluded from totals
  v.literal("income"),
);

export const flag = v.union(
  v.literal("uncategorised"),
  v.literal("new_merchant"),
  v.literal("possible_duplicate"),
  v.literal("fx_fee"),
  v.literal("price_change"),
);

export const categorySource = v.union(
  v.literal("rule"),
  v.literal("agent"), // the agent's guess: waits for review
  v.literal("user"),
  v.literal("backfill"),
  v.literal("none"),
);

export const categoryKind = v.union(
  v.literal("spend"),
  v.literal("income"),
  v.literal("transfer"),
);

export const ruleMatch = v.union(
  v.literal("exact"),
  v.literal("prefix"),
  v.literal("contains"),
);

export const ruleOrigin = v.union(
  v.literal("seed"),
  v.literal("review"),
  v.literal("manual"),
  v.literal("agent"), // suggested through the MCP
);

/**
 * Agents can only suggest rules. A suggested rule never matches until
 * Marcus approves it on the site, which sets it to active.
 */
export const ruleStatus = v.union(v.literal("active"), v.literal("suggested"));

export const driveFileStatus = v.union(
  v.literal("imported"),
  v.literal("skipped"),
  v.literal("failed"),
);

export const statementOrigin = v.union(
  v.literal("mcp"),
  v.literal("backfill"),
  v.literal("manual"),
);

export type SourceKind = Infer<typeof sourceKind>;
export type PaymentMethod = Infer<typeof paymentMethod>;
export type TxnType = Infer<typeof txnType>;
export type Flag = Infer<typeof flag>;
export type CategorySource = Infer<typeof categorySource>;
export type CategoryKind = Infer<typeof categoryKind>;
export type RuleMatch = Infer<typeof ruleMatch>;
export type RuleOrigin = Infer<typeof ruleOrigin>;
export type RuleStatus = Infer<typeof ruleStatus>;
export type DriveFileStatus = Infer<typeof driveFileStatus>;
export type StatementOrigin = Infer<typeof statementOrigin>;

/** Types that never count as spending, whatever the `excluded` field says. */
export const NON_SPENDING_TYPES: readonly TxnType[] = [
  "bill_payment",
  "own_transfer",
  "income",
];
