import { getAuthUserId } from "@convex-dev/auth/server";
import { zodToConvex } from "convex-helpers/server/zod4";
import { v } from "convex/values";
import { todayInAppTimeZone } from "../lib/mcp/dates";
import { deriveFlags, type FlagRow } from "../lib/statements/flags";
import {
  CATEGORIES,
  statementRowSchema,
  statementSchema,
  type Flag,
  type StatementInput,
} from "../lib/statements/schema";
import { addMonths, isOutgoing, outgoingByCard, spendingSummary } from "../lib/statements/spending";
import { validateStatement, type ParsedRow } from "../lib/statements/validate";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { userCards } from "./lib/cards";

// Statement import, replace and reads for the MCP tools (lib/mcp/server.ts),
// plus the signed-in Spending page query (spendingDashboard).
// Every write check runs before the first write, so a failure returns
// { ok: false, error } and writes nothing. Rows keep the category the agent
// sent; the agent applies merchant rules itself (list_categories returns them).

const vPayload = zodToConvex(statementSchema);
const vCard = zodToConvex(statementSchema.shape.card);
const vMonth = v.string(); // YYYY-MM
const ROWS_PAGE_SIZE = 50;

const publicCard = ({ issuer, product, last4, label }: Doc<"cards">) => ({ issuer, product, last4, label });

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

async function findCard(ctx: QueryCtx, userId: Id<"users">, card: StatementInput["card"]) {
  const found = await ctx.db
    .query("cards")
    .withIndex("by_userId_and_issuer_and_last4", (q) =>
      q.eq("userId", userId).eq("issuer", card.issuer).eq("last4", card.last4),
    )
    .unique();
  if (found) return found;
  return {
    ok: false,
    error: "unknown_card",
    knownCards: (await userCards(ctx, userId)).map(publicCard),
  } as const;
}

function findStatement(ctx: QueryCtx, userId: Id<"users">, cardId: Id<"cards">, month: string) {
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
  },
});

// Swaps in the full corrected rows of one statement, found by the payload's
// card and month (and, if given, it must also be `statementId`). No sha256
// duplicate check. Web edits on the old rows are dropped.
export const replaceStatement = internalMutation({
  args: {
    userId: v.id("users"),
    // A string, so an id that isn't this statement's (even malformed) is statement_not_found.
    statementId: v.optional(v.string()),
    payload: vPayload,
    dryRun: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, statementId, payload, dryRun }) => {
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
  },
});

// Rows with their read-time flags (dismissed ones removed). Flags for a month
// are derived against all earlier rows, so `rows` must start at the user's
// first row: pass every row before `untilMonth` (exclusive), oldest first.
async function rowsWithFlags(ctx: QueryCtx, userId: Id<"users">, untilMonth?: string) {
  const rows = await ctx.db
    .query("spendRows")
    .withIndex("by_userId_and_txnDate", (q) =>
      untilMonth ? q.eq("userId", userId).lt("txnDate", `${untilMonth}-01`) : q.eq("userId", userId),
    )
    .collect();
  const byMonth = new Map<string, Doc<"spendRows">[]>();
  for (const row of rows) {
    const month = row.txnDate.slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month)!.push(row);
  }
  const history: FlagRow[] = [];
  const flagged: { row: Doc<"spendRows">; flags: Flag[] }[] = [];
  for (const batch of byMonth.values()) {
    const flags = deriveFlags(batch, history);
    batch.forEach((row, i) =>
      flagged.push({ row, flags: flags[i].filter((f) => !row.dismissedFlags.includes(f)) }),
    );
    history.push(...batch);
  }
  return flagged;
}

export const listCards = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => ({ cards: (await userCards(ctx, userId)).map(publicCard) }),
});

export const listCategories = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const rules = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_merchantKey", (q) => q.eq("userId", userId))
      .collect();
    return {
      categories: CATEGORIES,
      merchantRules: rules.map(({ merchantKey, category }) => ({ merchantKey, category })),
    };
  },
});

// Which card-months from `from` to `to` (YYYY-MM, inclusive) are imported.
export const listStatements = internalQuery({
  args: { userId: v.id("users"), from: vMonth, to: vMonth },
  handler: async (ctx, { userId, from, to }) => {
    const months: string[] = [];
    for (let m = from; m <= to && months.length < 120; m = addMonths(m, 1)) months.push(m);
    const cards = await Promise.all(
      (await userCards(ctx, userId)).map(async (card) => {
        const statements = await ctx.db
          .query("statements")
          .withIndex("by_userId_and_cardId_and_statementMonth", (q) =>
            q.eq("userId", userId).eq("cardId", card._id).gte("statementMonth", from).lte("statementMonth", to),
          )
          .collect();
        const byMonth = new Map(statements.map((s) => [s.statementMonth, s]));
        return {
          ...publicCard(card),
          months: months.map((month) => {
            const s = byMonth.get(month);
            return s
              ? {
                  month,
                  status: "imported" as const,
                  statementId: s._id,
                  rowCount: s.rowCount,
                  printedTotalCents: s.printedTotalCents,
                  importedAt: s.importedAt,
                  replacedAt: s.replacedAt,
                }
              : { month, status: "missing" as const };
          }),
        };
      }),
    );
    return { from, to, cards };
  },
});

export const getSpending = internalQuery({
  args: { userId: v.id("users"), month: vMonth },
  handler: async (ctx, { userId, month }) => {
    const flagged = await rowsWithFlags(ctx, userId, addMonths(month, 1));
    const { byCard, ...summary } = spendingSummary(flagged.map(({ row }) => row), month);
    const cards = new Map((await userCards(ctx, userId)).map((card) => [card._id as string, card]));
    return {
      ...summary,
      byCard: Object.entries(byCard).map(([cardId, cents]) => ({
        ...publicCard(cards.get(cardId)!),
        outgoingCents: cents,
      })),
      flaggedCount: flagged.filter(
        ({ row, flags }) => row.txnDate.startsWith(month) && !row.excluded && flags.length > 0,
      ).length,
    };
  },
});

// A page of rows, newest first. `cursor` is the offset from the last page.
export const listSpendRows = internalQuery({
  args: {
    userId: v.id("users"),
    month: v.optional(vMonth),
    card: v.optional(vCard),
    category: v.optional(zodToConvex(statementRowSchema.shape.category)),
    flaggedOnly: v.optional(v.boolean()),
    search: v.optional(v.string()),
    cursor: v.optional(v.string()),
  },
  handler: async (ctx, { userId, month, card, category, flaggedOnly, search, cursor }) => {
    const cardDoc = card ? await findCard(ctx, userId, card) : null;
    if (cardDoc && "error" in cardDoc) return cardDoc;
    const cards = new Map((await userCards(ctx, userId)).map((c) => [c._id as string, c]));
    const needle = search?.trim().toUpperCase();
    const matches = (await rowsWithFlags(ctx, userId, month && addMonths(month, 1)))
      .filter(
        ({ row, flags }) =>
          (!month || row.txnDate.startsWith(month)) &&
          (!cardDoc || row.cardId === cardDoc._id) &&
          (!category || row.category === category) &&
          (!flaggedOnly || (flags.length > 0 && !row.excluded)) &&
          (!needle || row.description.toUpperCase().includes(needle)),
      )
      .reverse();
    const offset = Number(cursor ?? 0);
    const page = matches.slice(offset, offset + ROWS_PAGE_SIZE);
    return {
      ok: true,
      total: matches.length,
      rows: page.map(({ row, flags }) => ({
        id: row._id,
        statementId: row.statementId,
        card: publicCard(cards.get(row.cardId)!),
        txnDate: row.txnDate,
        postDate: row.postDate,
        description: row.description,
        merchantKey: row.merchantKey,
        amountCents: row.amountCents,
        kind: row.kind,
        category: row.category,
        foreign: row.foreign,
        excluded: row.excluded,
        flags,
      })),
      nextCursor: offset + ROWS_PAGE_SIZE < matches.length ? String(offset + ROWS_PAGE_SIZE) : null,
    } as const;
  },
});

/**
 * Everything the Spending page shows for one month (default: the latest month
 * with rows), for the signed-in user. Null when signed out.
 */
export const spendingDashboard = query({
  args: { month: v.optional(vMonth) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const flagged = await rowsWithFlags(ctx, userId);
    const rows = flagged.map(({ row }) => row);
    const cards = await userCards(ctx, userId);
    const withData = [...new Set(rows.map((row) => row.txnDate.slice(0, 7)))].sort().reverse();
    const month = args.month ?? withData[0] ?? todayInAppTimeZone().slice(0, 7);
    const summary = spendingSummary(rows, month);
    const [topCategory, topCategoryCents] =
      Object.entries(summary.byCategory).sort(([, a], [, b]) => b - a)[0] ?? [];
    const monthRows = flagged
      .filter(({ row }) => row.txnDate.startsWith(month) && isOutgoing(row))
      .reverse();
    const imported = await Promise.all(
      cards.map((card) => findStatement(ctx, userId, card._id, month)),
    );
    const cardInfo = new Map(cards.map((card) => [card._id as string, card]));
    return {
      ...summary,
      months: [...new Set([month, ...withData])].sort().reverse(),
      hasStatements: rows.length > 0,
      topCategory: topCategory ? { category: topCategory, cents: topCategoryCents! } : null,
      flaggedCount: monthRows.filter(({ flags }) => flags.length > 0).length,
      statementsImported: imported.filter(Boolean).length,
      cardCount: cards.length,
      chart: {
        cards: cards.map(({ _id, label, last4 }) => ({ id: _id, label, last4 })),
        points: outgoingByCard(rows, Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11))),
      },
      rows: monthRows.map(({ row, flags }) => ({
        id: row._id,
        txnDate: row.txnDate,
        description: row.description,
        category: row.category,
        kind: row.kind,
        amountCents: row.amountCents,
        foreign: row.foreign,
        card: { label: cardInfo.get(row.cardId)?.label ?? "", last4: cardInfo.get(row.cardId)?.last4 ?? "" },
        flags,
      })),
    };
  },
});
