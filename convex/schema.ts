import { zodToConvex } from "convex-helpers/server/zod4";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { z } from "zod";
import { FLAGS, statementRowSchema, statementSchema } from "../features/statements/lib/schema";

// Statement field validators come from the shared zod schema.
const row = statementRowSchema.shape;

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    image: v.optional(v.string()),
  }),

  transactions: defineTable({
    userId: v.string(),
    type: v.union(v.literal("BUY"), v.literal("SELL")),
    date: v.string(), // YYYY-MM-DD
    priceUSD: v.number(),
    units: v.number(),
    transactionCostUSD: v.number(),
    investedCapitalUSD: v.number(), // derived: priceUSD × units
    totalCapitalOutputUSD: v.number(), // derived: investedCapitalUSD + transactionCostUSD
    createdAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_userId_date", ["userId", "date"]),

  // Personal API keys used by MCP clients (Authorization: Bearer <key>).
  // Only the SHA-256 hash of the key is stored; the raw key is shown once.
  apiKeys: defineTable({
    userId: v.id("users"),
    name: v.string(),
    hashedKey: v.string(), // hex SHA-256 of the raw key
    prefix: v.string(), // first characters of the raw key, for display
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    // Missing means "write", so keys created before scopes keep working.
    scope: v.optional(v.union(v.literal("read"), v.literal("write"))),
  })
    .index("by_hashedKey", ["hashedKey"])
    .index("by_userId", ["userId"]),

  // Credit cards, added by the owner on Settings > Cards. Unique per
  // user + issuer + last4 (enforced by the writer).
  cards: defineTable({
    userId: v.id("users"),
    issuer: v.string(),
    product: v.string(),
    last4: v.string(),
    label: v.string(),
    sortOrder: v.number(),
  }).index("by_userId_and_issuer_and_last4", ["userId", "issuer", "last4"]),

  // One imported statement per card per month.
  statements: defineTable({
    userId: v.id("users"),
    cardId: v.id("cards"),
    statementMonth: v.string(), // YYYY-MM
    periodStart: v.string(), // YYYY-MM-DD
    periodEnd: v.string(), // YYYY-MM-DD
    printedTotalCents: v.number(),
    source: zodToConvex(statementSchema.shape.source),
    rowCount: v.number(),
    importedAt: v.number(),
    replacedAt: v.optional(v.number()),
    importedByKeyId: v.optional(v.id("apiKeys")),
  })
    .index("by_userId_and_cardId_and_statementMonth", ["userId", "cardId", "statementMonth"])
    .index("by_userId_and_source_sha256", ["userId", "source.sha256"]),

  // Statement rows. Separate from `transactions`, which are CSPX trades.
  // Flags are derived when read; only dismissals are stored.
  spendRows: defineTable({
    userId: v.id("users"),
    statementId: v.id("statements"),
    cardId: v.id("cards"),
    txnDate: v.string(), // YYYY-MM-DD
    postDate: v.optional(v.string()),
    description: v.string(),
    merchantKey: v.string(),
    amountCents: v.number(), // + = money out
    kind: zodToConvex(row.kind),
    foreign: zodToConvex(row.foreign),
    category: zodToConvex(row.category),
    excluded: v.boolean(),
    dismissedFlags: v.array(zodToConvex(z.enum(FLAGS))),
  })
    .index("by_statementId", ["statementId"])
    .index("by_userId_and_txnDate", ["userId", "txnDate"])
    .index("by_userId_and_merchantKey", ["userId", "merchantKey"]),

  // Category for a merchant, written when the owner re-categorises "for this
  // merchant". Agents read these via list_categories and apply them.
  merchantRules: defineTable({
    userId: v.id("users"),
    merchantKey: v.string(),
    category: zodToConvex(row.category),
  }).index("by_userId_and_merchantKey", ["userId", "merchantKey"]),
});
