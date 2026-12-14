import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  categoryKind,
  categorySource,
  driveFileStatus,
  flag,
  paymentMethod,
  ruleMatch,
  ruleOrigin,
  ruleStatus,
  sourceKind,
  statementOrigin,
  txnType,
} from "./validators";

/**
 * Statement spending tables. Spread into `defineSchema` in `convex/schema.ts`.
 *
 * Money rules:
 *   - `amountCents` is an integer in SGD cents. Positive = money out,
 *     negative = money in (refund, cashback).
 *   - `foreignAmount` is for display only and never adds to totals.
 *   - Dates are `YYYY-MM-DD` in Singapore time. `month` is `YYYY-MM` from
 *     `txnDate`; `statementMonth` stays on the statement.
 *   - `excluded: true` keeps a row out of spending totals.
 */
export const spendingTables = {
  /** A card, a bank account or cash. Never the full card or account number. */
  fundingSources: defineTable({
    userId: v.id("users"),
    name: v.string(), // "UOB PPV"
    kind: sourceKind,
    issuer: v.string(), // "UOB"
    last4: v.optional(v.string()),
    statementDay: v.optional(v.number()), // 1-31, for coverage
    activeFromMonth: v.optional(v.string()), // "2026-01"
    order: v.number(),
    archivedAt: v.optional(v.number()),
  }).index("by_userId_and_order", ["userId", "order"]),

  categories: defineTable({
    userId: v.id("users"),
    name: v.string(),
    kind: categoryKind,
    color: v.optional(v.string()), // chart token, e.g. "chart-3"
    order: v.number(),
    archivedAt: v.optional(v.number()),
  })
    .index("by_userId_and_order", ["userId", "order"])
    .index("by_userId_and_name", ["userId", "name"]),

  /**
   * Maps a merchantKey pattern to a category (and optionally a type).
   * Only `status: "active"` rules match. Agents add `suggested` rules.
   */
  merchantRules: defineTable({
    userId: v.id("users"),
    match: ruleMatch,
    pattern: v.string(), // compared with merchantKey
    sourceId: v.optional(v.id("fundingSources")), // limit to one source
    categoryId: v.id("categories"),
    setType: v.optional(txnType), // e.g. bill_payment
    setExcluded: v.optional(v.boolean()),
    priority: v.number(), // higher wins
    origin: ruleOrigin,
    status: ruleStatus,
    suggestedBy: v.optional(v.string()), // agentLabel of the suggesting agent
    reason: v.optional(v.string()), // why the agent suggested it, shown on the Rules page
    apiKeyId: v.optional(v.id("apiKeys")), // key that suggested it
    approvedAt: v.optional(v.number()),
    hits: v.number(),
    createdAt: v.number(),
  })
    .index("by_userId_and_status_and_priority", ["userId", "status", "priority"])
    .index("by_userId_and_pattern", ["userId", "pattern"]),

  /** Import status of one Google Drive PDF. */
  driveFiles: defineTable({
    userId: v.id("users"),
    driveFileId: v.string(),
    fileMd5: v.optional(v.string()), // Drive md5Checksum
    fileName: v.string(),
    status: driveFileStatus,
    reason: v.optional(v.string()),
    statementId: v.optional(v.id("statements")),
    attempts: v.number(),
    updatedAt: v.number(),
  })
    .index("by_userId_and_driveFileId", ["userId", "driveFileId"])
    .index("by_userId_and_fileMd5", ["userId", "fileMd5"])
    .index("by_userId_and_status", ["userId", "status"]),

  /** One imported statement: a source and a statement month. */
  statements: defineTable({
    userId: v.id("users"),
    sourceId: v.id("fundingSources"),
    statementMonth: v.string(), // "2026-11"
    periodStart: v.optional(v.string()),
    periodEnd: v.string(),
    origin: statementOrigin,
    driveFileId: v.optional(v.string()),
    debitsCents: v.number(), // sum of money-out rows
    creditsCents: v.number(), // sum of money-in rows, as a positive number
    openingBalanceCents: v.optional(v.number()),
    closingBalanceCents: v.optional(v.number()),
    rowCount: v.number(),
    importedAt: v.number(),
    apiKeyId: v.optional(v.id("apiKeys")),
    agentLabel: v.optional(v.string()), // "Claude", "ChatGPT", free text
  })
    .index("by_userId_and_sourceId_and_statementMonth", [
      "userId",
      "sourceId",
      "statementMonth",
    ])
    .index("by_userId_and_statementMonth", ["userId", "statementMonth"]),

  /**
   * One row on a statement, or one manual expense. The dashboard groups by
   * `month`, which comes from `txnDate` (not the statement month).
   */
  spendingTransactions: defineTable({
    userId: v.id("users"),
    sourceId: v.id("fundingSources"),
    statementId: v.optional(v.id("statements")), // none for manual rows
    txnDate: v.string(),
    postDate: v.optional(v.string()),
    month: v.string(), // from txnDate
    description: v.string(), // as printed
    merchantKey: v.string(), // see convex/lib/spending/merchant.ts
    amountCents: v.number(),
    foreignCurrency: v.optional(v.string()),
    foreignAmount: v.optional(v.number()),
    type: txnType,
    method: paymentMethod,
    categoryId: v.optional(v.id("categories")),
    categorySource,
    excluded: v.boolean(),
    flags: v.array(flag),
    needsReview: v.boolean(), // stored, so the review list is one index range
    reviewedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    dedupeKey: v.string(), // source|date|cents|merchantKey|n
    createdAt: v.number(),
  })
    .index("by_userId_and_month", ["userId", "month"])
    .index("by_userId_and_txnDate", ["userId", "txnDate"])
    .index("by_userId_and_sourceId_and_month", ["userId", "sourceId", "month"])
    // txnDate variants keep the Transactions table in date order. A month
    // filter is a txnDate range ("2026-11-01".."2026-11-31").
    .index("by_userId_and_sourceId_and_txnDate", ["userId", "sourceId", "txnDate"])
    .index("by_userId_and_categoryId_and_month", [
      "userId",
      "categoryId",
      "month",
    ])
    .index("by_userId_and_categoryId_and_txnDate", ["userId", "categoryId", "txnDate"])
    .index("by_userId_and_needsReview_and_txnDate", [
      "userId",
      "needsReview",
      "txnDate",
    ])
    .index("by_userId_and_merchantKey_and_txnDate", [
      "userId",
      "merchantKey",
      "txnDate",
    ])
    .index("by_userId_and_dedupeKey", ["userId", "dedupeKey"])
    .index("by_statementId", ["statementId"])
    .searchIndex("search_description", {
      searchField: "description",
      filterFields: ["userId", "month", "sourceId"],
    }),
};
