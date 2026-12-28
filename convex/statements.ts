import { getAuthUserId } from "@convex-dev/auth/server";
import { zodToConvex } from "convex-helpers/server/zod4";
import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { CATEGORIES, FLAGS, isFeeKind, statementRowSchema, statementSchema } from "../features/statements/lib/schema";
import { addMonths, isOutgoing, outgoingByCard, spendingSummary } from "../features/statements/lib/spending";
import { todayInAppTimeZone } from "../lib/dates";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { findCard, publicCard, userCards } from "./lib/cards";
import { ownRows, recategorise } from "./lib/statements/editing";
import { needsALook, rowsWithFlags, type FlaggedRow } from "./lib/statements/flaggedRows";
import * as importing from "./lib/statements/importing";
import { matchTransactions, vTransactionFilters } from "./lib/statements/transactionFilters";
import { agentRowView, spendingRowView, statementDetails, transactionRowView } from "./lib/statements/views";

// Registered statement functions. Internal ones back the MCP tools
// (features/mcp/lib/statements.ts); public ones back the Spending and
// Transactions pages. The logic is in ./lib/statements.

const vPayload = zodToConvex(statementSchema);
const vCard = zodToConvex(statementSchema.shape.card);
const vMonth = v.string(); // YYYY-MM
const vCategory = zodToConvex(statementRowSchema.shape.category);
const ROWS_PAGE_SIZE = 50;
const TRANSACTIONS_PAGE_SIZE = 20;

export const importStatement = internalMutation({
  args: {
    userId: v.id("users"),
    payload: vPayload,
    dryRun: v.optional(v.boolean()),
    keyId: v.optional(v.id("apiKeys")),
  },
  handler: (ctx, args) => importing.importStatement(ctx, args),
});

export const replaceStatement = internalMutation({
  args: {
    userId: v.id("users"),
    // A string, so an id that isn't this statement's (even malformed) is statement_not_found.
    statementId: v.optional(v.string()),
    payload: vPayload,
    dryRun: v.optional(v.boolean()),
  },
  handler: (ctx, args) => importing.replaceStatement(ctx, args),
});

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
    const { byCard, ...summary } = spendingSummary(
      flagged.map(({ row }) => row),
      month,
    );
    const cards = new Map((await userCards(ctx, userId)).map((card) => [card._id as string, card]));
    return {
      ...summary,
      byCard: Object.entries(byCard).map(([cardId, cents]) => ({
        ...publicCard(cards.get(cardId)!),
        outgoingCents: cents,
      })),
      flaggedCount: flagged.filter((f) => f.row.txnDate.startsWith(month) && needsALook(f)).length,
    };
  },
});

// A page of rows, newest first. `cursor` is the offset from the last page.
export const listSpendRows = internalQuery({
  args: {
    userId: v.id("users"),
    month: v.optional(vMonth),
    card: v.optional(vCard),
    category: v.optional(vCategory),
    flaggedOnly: v.optional(v.boolean()),
    search: v.optional(v.string()),
    cursor: v.optional(v.string()),
  },
  handler: async (ctx, { userId, month, card, category, flaggedOnly, search, cursor }) => {
    const cardDoc = card ? await findCard(ctx, userId, card) : null;
    if (cardDoc && "error" in cardDoc) return cardDoc;
    const needle = search?.trim().toUpperCase();
    const matches = (await rowsWithFlags(ctx, userId, month && addMonths(month, 1)))
      .filter(
        (f) =>
          (!month || f.row.txnDate.startsWith(month)) &&
          (!cardDoc || f.row.cardId === cardDoc._id) &&
          (!category || f.row.category === category) &&
          (!flaggedOnly || needsALook(f)) &&
          (!needle || f.row.description.toUpperCase().includes(needle)),
      )
      .reverse();
    const offset = Number(cursor ?? 0);
    const page = matches.slice(offset, offset + ROWS_PAGE_SIZE);
    return {
      ok: true,
      total: matches.length,
      rows: page.map(agentRowView(await userCards(ctx, userId))),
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
    const [topCategory, topCategoryCents] = Object.entries(summary.byCategory).sort(([, a], [, b]) => b - a)[0] ?? [];
    const monthRows = flagged.filter(({ row }) => row.txnDate.startsWith(month) && isOutgoing(row)).reverse();
    const imported = await Promise.all(cards.map((card) => importing.findStatement(ctx, userId, card._id, month)));
    return {
      ...summary,
      months: [...new Set([month, ...withData])].sort().reverse(),
      hasStatements: rows.length > 0,
      topCategory: topCategory ? { category: topCategory, cents: topCategoryCents! } : null,
      flaggedCount: monthRows.filter(needsALook).length,
      statementsImported: imported.filter(Boolean).length,
      cardCount: cards.length,
      chart: {
        cards: cards.map(({ _id, label, last4 }) => ({ id: _id, label, last4 })),
        points: outgoingByCard(
          rows,
          Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11)),
        ),
      },
      rows: monthRows.map(spendingRowView(cards)),
    };
  },
});

// --- Transactions page (session auth, the signed-in user's rows only) ---

/**
 * One page (20 rows) of the signed-in user's outgoing rows (every row of the
 * statement, with a statementId) matching the filters, with totals over every
 * match. Excluded rows, payments, refunds and cashback are listed but left out
 * of the totals. Null when signed out.
 */
export const transactions = query({
  args: { ...vTransactionFilters.fields, page: v.optional(v.number()) },
  handler: async (ctx, { page = 1, ...filters }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const flagged = await rowsWithFlags(ctx, userId);
    const cards = await userCards(ctx, userId);
    const matches = matchTransactions(flagged, filters);
    const statements = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_cardId_and_statementMonth", (q) => q.eq("userId", userId))
      .collect();
    const selected = statements.find((s) => s._id === filters.statementId);
    const cardOrder = new Map(cards.map((card, i) => [card._id, i]));
    const pageCount = Math.max(1, Math.ceil(matches.length / TRANSACTIONS_PAGE_SIZE));
    const current = Math.min(Math.max(1, Math.floor(page)), pageCount);
    const start = (current - 1) * TRANSACTIONS_PAGE_SIZE;
    const pageRows = matches.slice(start, start + TRANSACTIONS_PAGE_SIZE);
    const sum = (rows: FlaggedRow[]) =>
      rows.reduce((cents, { row }) => cents + (isOutgoing(row) ? row.amountCents : 0), 0);
    return {
      hasStatements: flagged.length > 0,
      months: [...new Set(flagged.map(({ row }) => row.txnDate.slice(0, 7)))].sort().reverse(),
      cards: cards.map(({ _id, label, last4 }) => ({ id: _id, label, last4 })),
      // Newest month first, then in card order.
      statements: statements
        .sort(
          (a, b) =>
            b.statementMonth.localeCompare(a.statementMonth) || cardOrder.get(a.cardId)! - cardOrder.get(b.cardId)!,
        )
        .map(({ _id, cardId, statementMonth }) => ({ id: _id, cardId, month: statementMonth })),
      statement: selected ? statementDetails(selected, flagged) : null,
      total: matches.length,
      shownCents: sum(matches),
      feesCents: sum(matches.filter(({ row }) => isFeeKind(row.kind))),
      flaggedCount: matches.filter(needsALook).length,
      page: current,
      pageCount,
      pageStart: start,
      pageCents: sum(pageRows),
      rows: pageRows.map(transactionRowView(cards)),
    };
  },
});

/** Every row matching the filters, in the same order, for the CSV export. Null when signed out. */
export const exportTransactions = query({
  args: vTransactionFilters.fields,
  handler: async (ctx, filters) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const matches = matchTransactions(await rowsWithFlags(ctx, userId), filters);
    return matches.map(transactionRowView(await userCards(ctx, userId)));
  },
});

/**
 * Sets the category of up to one page of rows. With applyToMerchant, also
 * saves a merchant rule for each row's merchantKey (agents read it through
 * list_categories and apply it on later imports; the server does not) and
 * re-categorises the user's other rows of that merchant. Returns how many
 * rows changed.
 */
export const setCategory = mutation({
  args: { ids: v.array(v.id("spendRows")), category: vCategory, applyToMerchant: v.optional(v.boolean()) },
  handler: async (ctx, { ids, category, applyToMerchant }) => {
    if (ids.length > TRANSACTIONS_PAGE_SIZE) throw new ConvexError("Select at most one page of rows.");
    const { userId, rows } = await ownRows(ctx, ids);
    return { updated: await recategorise(ctx, { userId, rows, category, applyToMerchant }) };
  },
});

/** Excluded rows stay listed but are left out of every total. */
export const setExcluded = mutation({
  args: { id: v.id("spendRows"), excluded: v.boolean() },
  handler: async (ctx, { id, excluded }) => {
    await ownRows(ctx, [id]);
    await ctx.db.patch(id, { excluded });
    return null;
  },
});

export const dismissFlag = mutation({
  args: { id: v.id("spendRows"), flag: zodToConvex(z.enum(FLAGS)) },
  handler: async (ctx, { id, flag }) => {
    const { rows } = await ownRows(ctx, [id]);
    if (!rows[0].dismissedFlags.includes(flag)) {
      await ctx.db.patch(id, { dismissedFlags: [...rows[0].dismissedFlags, flag] });
    }
    return null;
  },
});
