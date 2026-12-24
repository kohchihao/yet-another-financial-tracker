import { getAuthUserId } from "@convex-dev/auth/server";
import { zodToConvex } from "convex-helpers/server/zod4";
import { ConvexError, v, type Infer } from "convex/values";
import { z } from "zod";
import { todayInAppTimeZone } from "../lib/dates";
import { deriveFlags, type FlagRow } from "../features/statements/lib/flags";
import {
  CATEGORIES,
  FLAGS,
  OUTGOING_KINDS,
  statementRowSchema,
  statementSchema,
  type Flag,
  type RowKind,
  type StatementInput,
} from "../features/statements/lib/schema";
import { addMonths, isOutgoing, outgoingByCard, spendingSummary } from "../features/statements/lib/spending";
import { validateStatement, type ParsedRow } from "../features/statements/lib/validate";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { userCards } from "./lib/cards";
import { requireUser } from "./lib/session";

// Statement import, replace and reads for the MCP tools (features/mcp/lib/server.ts),
// plus the signed-in Spending and Transactions page queries and web edits.
// Every write check runs before the first write, so a failure returns
// { ok: false, error } and writes nothing. Rows keep the category the agent
// sent; the agent applies merchant rules itself (list_categories returns them).

const vPayload = zodToConvex(statementSchema);
const vCard = zodToConvex(statementSchema.shape.card);
const vMonth = v.string(); // YYYY-MM
const vCategory = zodToConvex(statementRowSchema.shape.category);
const ROWS_PAGE_SIZE = 50;
const TRANSACTIONS_PAGE_SIZE = 20;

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
    category: v.optional(vCategory),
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

// --- Transactions page (session auth, the signed-in user's rows only) ---

const OUTGOING = new Set<RowKind>(OUTGOING_KINDS);

const vTransactionFilters = v.object({
  month: v.optional(vMonth),
  cardId: v.optional(v.id("cards")),
  // One whole statement: every kind of row is listed, not just outgoing ones.
  statementId: v.optional(v.id("statements")),
  category: v.optional(vCategory),
  flaggedOnly: v.optional(v.boolean()),
  search: v.optional(v.string()), // merchant text, or an amount such as "18.40" or "S$1,174.93"
  sort: v.optional(
    v.union(v.literal("date_desc"), v.literal("date_asc"), v.literal("amount_desc"), v.literal("amount_asc")),
  ),
});
type TransactionFilters = Infer<typeof vTransactionFilters>;
type Flagged = { row: Doc<"spendRows">; flags: Flag[] };

// Outgoing rows (purchases, fees, interest; excluded ones too) matching the
// filters, sorted (default: date, newest first). With a statementId, payments,
// refunds and cashback are in too, so the rows can be checked against the PDF.
function matchTransactions(flagged: Flagged[], f: TransactionFilters) {
  const text = f.search?.trim().toUpperCase();
  const amount = text?.replace(/^S\$/, "").replaceAll(",", "");
  const isAmount = !!amount && /^\d*\.?\d+$/.test(amount);
  const newest = flagged
    .filter(
      ({ row, flags }) =>
        (f.statementId ? row.statementId === f.statementId : OUTGOING.has(row.kind)) &&
        (!f.month || row.txnDate.startsWith(f.month)) &&
        (!f.cardId || row.cardId === f.cardId) &&
        (!f.category || row.category === f.category) &&
        (!f.flaggedOnly || (flags.length > 0 && !row.excluded)) &&
        (!text ||
          row.description.toUpperCase().includes(text) ||
          (isAmount && (row.amountCents / 100).toFixed(2).includes(amount))),
    )
    .reverse(); // `flagged` is oldest first
  const sort = f.sort ?? "date_desc";
  if (sort === "date_desc") return newest;
  if (sort === "date_asc") return newest.reverse();
  // Stable sort: equal amounts stay newest first.
  const dir = sort === "amount_asc" ? 1 : -1;
  return newest.sort((a, b) => dir * (a.row.amountCents - b.row.amountCents));
}

async function transactionView(ctx: QueryCtx, userId: Id<"users">) {
  const cards = await userCards(ctx, userId);
  const byId = new Map(cards.map((card) => [card._id as string, card]));
  return {
    cards,
    view: ({ row, flags }: Flagged) => ({
      id: row._id,
      txnDate: row.txnDate,
      postDate: row.postDate,
      description: row.description,
      merchantKey: row.merchantKey,
      category: row.category,
      kind: row.kind,
      amountCents: row.amountCents,
      foreign: row.foreign,
      excluded: row.excluded,
      card: { label: byId.get(row.cardId)?.label ?? "", last4: byId.get(row.cardId)?.last4 ?? "" },
      flags,
    }),
  };
}

/** What was imported for one statement, over all its rows (excluded ones too), whatever the other filters. */
function statementDetails(statement: Doc<"statements">, flagged: Flagged[]) {
  const rows = flagged.filter(({ row }) => row.statementId === statement._id);
  return {
    sourceKind: statement.source.kind,
    filename: statement.source.filename ?? null,
    periodStart: statement.periodStart,
    periodEnd: statement.periodEnd,
    // For a sheet backfill this was added up from the rows, not read off a statement.
    printedTotalCents: statement.printedTotalCents,
    importedTotalCents: rows.reduce((cents, { row }) => cents + row.amountCents, 0),
    rowCount: rows.length,
  };
}

/**
 * One page (20 rows) of the signed-in user's outgoing rows (every row of the
 * statement, with a statementId) matching the filters, with totals over every
 * match. Excluded rows are listed but left out of the totals. Null when
 * signed out.
 */
export const transactions = query({
  args: { ...vTransactionFilters.fields, page: v.optional(v.number()) },
  handler: async (ctx, { page = 1, ...filters }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const flagged = await rowsWithFlags(ctx, userId);
    const { cards, view } = await transactionView(ctx, userId);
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
    const sum = (rows: Flagged[]) => rows.reduce((cents, { row }) => cents + (row.excluded ? 0 : row.amountCents), 0);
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
      feesCents: sum(matches.filter(({ row }) => OUTGOING.has(row.kind) && row.kind !== "purchase")),
      flaggedCount: matches.filter(({ row, flags }) => !row.excluded && flags.length > 0).length,
      page: current,
      pageCount,
      pageStart: start,
      pageCents: sum(pageRows),
      rows: pageRows.map(view),
    };
  },
});

/** Every row matching the filters, in the same order, for the CSV export. Null when signed out. */
export const exportTransactions = query({
  args: vTransactionFilters.fields,
  handler: async (ctx, filters) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const { view } = await transactionView(ctx, userId);
    return matchTransactions(await rowsWithFlags(ctx, userId), filters).map(view);
  },
});

/** The rows, if they all belong to the signed-in user; throws otherwise. */
async function ownRows(ctx: MutationCtx, ids: Id<"spendRows">[]) {
  const userId = await requireUser(ctx);
  const rows = await Promise.all(ids.map((id) => ctx.db.get(id)));
  const owned = rows.filter((row): row is Doc<"spendRows"> => row?.userId === userId);
  if (owned.length !== ids.length) throw new ConvexError("Transaction not found.");
  return { userId, rows: owned };
}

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
    const changed = new Set<Id<"spendRows">>();
    const recategorise = async (row: Doc<"spendRows">) => {
      if (row.category === category) return;
      await ctx.db.patch(row._id, { category });
      changed.add(row._id);
    };
    for (const row of rows) await recategorise(row);
    if (applyToMerchant) {
      for (const merchantKey of new Set(rows.map((row) => row.merchantKey))) {
        const rule = await ctx.db
          .query("merchantRules")
          .withIndex("by_userId_and_merchantKey", (q) => q.eq("userId", userId).eq("merchantKey", merchantKey))
          .unique();
        if (rule) await ctx.db.patch(rule._id, { category });
        else await ctx.db.insert("merchantRules", { userId, merchantKey, category });
        const merchantRows = ctx.db
          .query("spendRows")
          .withIndex("by_userId_and_merchantKey", (q) => q.eq("userId", userId).eq("merchantKey", merchantKey));
        for await (const row of merchantRows) await recategorise(row);
      }
    }
    return { updated: changed.size };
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
