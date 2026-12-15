import { zodToConvex } from "convex-helpers/server/zod4";
import { v } from "convex/values";
import { statementSchema, type StatementInput } from "../lib/statements/schema";
import { validateStatement, type ParsedRow } from "../lib/statements/validate";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";

// Import and replace for MCP (wired up in a later task). Every check runs
// before the first write, so a failure returns { ok: false, error } and
// writes nothing. Rows keep the category the agent sent; the agent applies
// merchant rules itself.

const vPayload = zodToConvex(statementSchema);

// Shape refinements (date formats, regexes) that the Convex validator can't
// express, then the statement checks.
function check(payload: StatementInput) {
  const parsed = statementSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: "invalid_payload",
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    } as const;
  }
  return validateStatement(parsed.data);
}

async function findCard(ctx: MutationCtx, userId: Id<"users">, payload: StatementInput) {
  const card = await ctx.db
    .query("cards")
    .withIndex("by_userId_and_issuer_and_last4", (q) =>
      q.eq("userId", userId).eq("issuer", payload.card.issuer).eq("last4", payload.card.last4),
    )
    .unique();
  if (card) return card;
  const cards = await ctx.db
    .query("cards")
    .withIndex("by_userId_and_issuer_and_last4", (q) => q.eq("userId", userId))
    .collect();
  return {
    ok: false,
    error: "unknown_card",
    knownCards: cards.map(({ issuer, product, last4, label }) => ({ issuer, product, last4, label })),
  } as const;
}

function findStatement(ctx: MutationCtx, userId: Id<"users">, cardId: Id<"cards">, month: string) {
  return ctx.db
    .query("statements")
    .withIndex("by_userId_and_cardId_and_statementMonth", (q) =>
      q.eq("userId", userId).eq("cardId", cardId).eq("statementMonth", month),
    )
    .unique();
}

async function insertRows(
  ctx: MutationCtx,
  userId: Id<"users">,
  cardId: Id<"cards">,
  statementId: Id<"statements">,
  rows: ParsedRow[],
) {
  for (const row of rows) {
    await ctx.db.insert("spendRows", {
      ...row,
      userId,
      cardId,
      statementId,
      excluded: false,
      dismissedFlags: [],
    });
  }
}

export const importStatement = internalMutation({
  args: {
    userId: v.id("users"),
    payload: vPayload,
    dryRun: v.optional(v.boolean()),
    keyId: v.optional(v.id("apiKeys")),
  },
  handler: async (ctx, { userId, payload, dryRun, keyId }) => {
    const seen = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_source_sha256", (q) =>
        q.eq("userId", userId).eq("source.sha256", payload.source.sha256),
      )
      .first();
    if (seen) return { ok: true, status: "already_imported", statementId: seen._id } as const;

    const card = await findCard(ctx, userId, payload);
    if ("error" in card) return card;
    const existing = await findStatement(ctx, userId, card._id, payload.statementMonth);
    if (existing) {
      return {
        ok: false,
        error: "statement_exists",
        statementId: existing._id,
        hint: "This card and month is already imported from a different file. Use replace_statement.",
      } as const;
    }
    const result = check(payload);
    if (!result.ok) return result;
    if (dryRun) return { ok: true, status: "dry_run_ok", rowCount: result.rows.length } as const;

    const statementId = await ctx.db.insert("statements", {
      userId,
      cardId: card._id,
      statementMonth: payload.statementMonth,
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
      printedTotalCents: result.printedTotalCents,
      source: payload.source,
      rowCount: result.rows.length,
      importedAt: Date.now(),
      importedByKeyId: keyId,
    });
    await insertRows(ctx, userId, card._id, statementId, result.rows);
    return { ok: true, status: "imported", statementId, rowCount: result.rows.length } as const;
  },
});

// Swaps in the full corrected rows of one statement, found by the payload's
// card and month (and, if given, it must also be `statementId`). No sha256
// duplicate check. Web edits on the old rows are dropped.
export const replaceStatement = internalMutation({
  args: {
    userId: v.id("users"),
    statementId: v.optional(v.id("statements")),
    payload: vPayload,
    dryRun: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, statementId, payload, dryRun }) => {
    const card = await findCard(ctx, userId, payload);
    if ("error" in card) return card;
    const statement = await findStatement(ctx, userId, card._id, payload.statementMonth);
    if (!statement || (statementId !== undefined && statement._id !== statementId)) {
      return { ok: false, error: "statement_not_found" } as const;
    }
    const result = check(payload);
    if (!result.ok) return result;

    const oldRows = await ctx.db
      .query("spendRows")
      .withIndex("by_statementId", (q) => q.eq("statementId", statement._id))
      .collect();
    const counts = { rowsRemoved: oldRows.length, rowsAdded: result.rows.length };
    if (dryRun) return { ok: true, status: "dry_run_ok", statementId: statement._id, ...counts } as const;

    for (const row of oldRows) await ctx.db.delete(row._id);
    await insertRows(ctx, userId, card._id, statement._id, result.rows);
    await ctx.db.patch(statement._id, {
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
      printedTotalCents: result.printedTotalCents,
      source: payload.source,
      rowCount: result.rows.length,
      replacedAt: Date.now(),
    });
    return { ok: true, status: "replaced", statementId: statement._id, ...counts } as const;
  },
});
