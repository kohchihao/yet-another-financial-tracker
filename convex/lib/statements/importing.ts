import { statementSchema, type StatementInput } from "../../../features/statements/lib/schema";
import { validateStatement, type ParsedRow } from "../../../features/statements/lib/validate";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { findCard } from "../cards";

// Importing and replacing statements. Every check runs before the first write,
// so a failure returns { ok: false, error } and writes nothing. Rows keep the
// category the agent sent; the agent applies merchant rules itself
// (list_categories returns them).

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

export function findStatement(ctx: QueryCtx, userId: Id<"users">, cardId: Id<"cards">, month: string) {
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

interface ImportArgs {
  userId: Id<"users">;
  payload: StatementInput;
  dryRun?: boolean;
  keyId?: Id<"apiKeys">;
}

/** Imports a new statement. A file already imported (same sha256) is a success that changes nothing. */
export async function importStatement(ctx: MutationCtx, { userId, payload, dryRun, keyId }: ImportArgs) {
  const seen = await ctx.db
    .query("statements")
    .withIndex("by_userId_and_source_sha256", (q) =>
      q.eq("userId", userId).eq("source.sha256", payload.source.sha256),
    )
    .first();
  if (seen) return { ok: true, status: "already_imported", statementId: seen._id } as const;

  const card = await findCard(ctx, userId, payload.card);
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
}

interface ReplaceArgs {
  userId: Id<"users">;
  statementId?: string;
  payload: StatementInput;
  dryRun?: boolean;
}

/**
 * Swaps in the full corrected rows of one statement, found by the payload's
 * card and month (and, if given, it must also be `statementId`). No sha256
 * duplicate check. Web edits on the old rows are dropped.
 */
export async function replaceStatement(ctx: MutationCtx, { userId, statementId, payload, dryRun }: ReplaceArgs) {
  const card = await findCard(ctx, userId, payload.card);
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
}
