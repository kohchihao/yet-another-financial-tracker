import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import {
  NON_SPENDING_TYPES,
  type CategorySource,
  type Flag,
  type PaymentMethod,
} from "../../spending/validators";
import { insertSource, listSources } from "./catalog";
import { isIsoDate } from "./dates";
import { dedupeKey } from "./dedupe";
import { computeFlags, findTwins } from "./flags";
import { defaultMethod, maskCardNumbers } from "./importStatement";
import { merchantKey } from "./merchant";
import { toCents } from "./money";
import { flagTwins, needsReviewFor } from "./review";
import { matchRule } from "./rules";

/**
 * One expense added by hand (the Add expense sheet) or by an agent
 * (`add_expense`): cash, or a PayNow that should show before the bank
 * statement arrives. It has no statementId. When the statement arrives, its
 * row on the same source, date and amount gets `possible_duplicate` with
 * this one, and Marcus deletes one of the two.
 */

export const DESCRIPTION_MAX = 200;
export const NOTES_MAX = 500;
/** An agent that sends the same expense again within this window is retrying. */
export const RETRY_WINDOW_MS = 60_000;

export type ManualErrorCode =
  | "bad_input"
  | "bad_amount"
  | "future_date"
  | "archived_source"
  | "duplicate_retry";

function fail(code: ManualErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}

/** Who adds the row: Marcus on the site, or an agent through the MCP. */
export type ManualBy = "user" | "agent";

export interface ManualExpenseArgs {
  userId: Id<"users">;
  by: ManualBy;
  /** Undefined means Cash: the user's cash source, created on first use. */
  source?: Doc<"fundingSources">;
  category?: Doc<"categories">;
  txnDate: string;
  description: string;
  /** Money out, as typed: "12.50", "1,200". */
  amount: string;
  method?: PaymentMethod;
  notes?: string;
  /** Agents only: save even when the same expense was sent a minute ago. */
  allowDuplicate?: boolean;
  /** Singapore date of today, YYYY-MM-DD. */
  today: string;
  now: number;
}

export interface ManualExpenseResult {
  id: Id<"spendingTransactions">;
  flags: Flag[];
  needsReview: boolean;
  /** Stored rows now flagged as possible duplicates of this one. */
  duplicateOf: Id<"spendingTransactions">[];
}

/** Today's date in Singapore (UTC+8, no DST). */
export function todaySgt(now: number): string {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** The user's active cash source, created the first time it is needed. */
export async function cashSource(ctx: MutationCtx, userId: Id<"users">): Promise<Doc<"fundingSources">> {
  const sources = await listSources(ctx, userId, { includeArchived: false });
  const cash = sources.find((source) => source.kind === "cash");
  if (cash) return cash;
  const all = await listSources(ctx, userId, { includeArchived: true });
  const taken = new Set(all.map((source) => source.name.toLowerCase()));
  const name = taken.has("cash") ? "Cash (new)" : "Cash";
  const id = await insertSource(ctx, userId, { name, kind: "cash", issuer: "Cash" });
  return (await ctx.db.get(id))!;
}

export async function addManualExpense(ctx: MutationCtx, args: ManualExpenseArgs): Promise<ManualExpenseResult> {
  const { userId, now } = args;

  if (!isIsoDate(args.txnDate)) fail("bad_input", `"${args.txnDate}" is not a date (YYYY-MM-DD).`);
  if (args.txnDate > args.today) fail("future_date", `${args.txnDate} is in the future.`);

  const description = maskCardNumbers(args.description.replace(/\s+/g, " ").trim());
  if (description === "") fail("bad_input", "Add a description.");
  if (description.length > DESCRIPTION_MAX) {
    fail("bad_input", `The description is at most ${DESCRIPTION_MAX} characters.`);
  }

  let amountCents: number;
  try {
    amountCents = toCents(args.amount);
  } catch {
    return fail("bad_amount", `"${args.amount}" is not an amount, e.g. 12.50.`);
  }
  if (amountCents <= 0) fail("bad_amount", "The amount is money out: give a number above 0.");

  const notes = args.notes?.trim() || undefined;
  if (notes !== undefined && notes.length > NOTES_MAX) {
    fail("bad_input", `Notes are at most ${NOTES_MAX} characters.`);
  }

  const source = args.source ?? (await cashSource(ctx, userId));
  if (source.archivedAt !== undefined) fail("archived_source", `${source.name} is archived.`);
  const key = merchantKey(description) || description.toUpperCase();

  if (args.by === "agent" && !args.allowDuplicate) {
    const recent = await findTwins(ctx, userId, {
      sourceId: source._id,
      txnDate: args.txnDate,
      amountCents,
      merchantKey: key,
      manual: true,
    });
    const retry = recent.find(
      (row) => row.statementId === undefined && row.merchantKey === key && now - row.createdAt < RETRY_WINDOW_MS,
    );
    if (retry) {
      fail(
        "duplicate_retry",
        `The same expense was saved ${Math.round((now - retry.createdAt) / 1000)}s ago (id ${retry._id}). Pass allowDuplicate: true if this really is a second one.`,
      );
    }
  }

  const rules = await ctx.db
    .query("merchantRules")
    .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId).eq("status", "active"))
    .collect();
  const rule = matchRule(rules, { merchantKey: key, sourceId: source._id });

  let categoryId: Id<"categories"> | undefined;
  let categorySource: CategorySource = "none";
  if (args.category) {
    categoryId = args.category._id;
    // Marcus's own choice stands; an agent's guess waits for review.
    categorySource = args.by === "user" ? "user" : "agent";
  } else if (rule) {
    categoryId = rule.categoryId;
    categorySource = "rule";
  }

  const type = rule?.setType ?? "purchase";
  const excluded = rule?.setExcluded ?? NON_SPENDING_TYPES.includes(type);

  const computed = await computeFlags(
    ctx,
    userId,
    { sourceId: source._id, txnDate: args.txnDate, description, merchantKey: key, amountCents, type, excluded, categoryId },
    { seenMerchants: new Set(), foreignDates: new Set() },
    true,
  );
  // Marcus typed this merchant himself: it is not news to him.
  const flags = args.by === "user" ? computed.flags.filter((flag) => flag !== "new_merchant") : computed.flags;
  const needsReview = needsReviewFor(flags, categorySource);

  const id = await ctx.db.insert("spendingTransactions", {
    userId,
    sourceId: source._id,
    txnDate: args.txnDate,
    month: args.txnDate.slice(0, 7),
    description,
    merchantKey: key,
    amountCents,
    type,
    method: args.method ?? defaultMethod(source.kind, description),
    categoryId,
    categorySource,
    excluded,
    flags,
    needsReview,
    notes,
    // A manual row never collides with a statement row's key.
    dedupeKey: `manual|${now}|${dedupeKey({ sourceId: source._id, txnDate: args.txnDate, amountCents, merchantKey: key, occurrence: 0 })}`,
    createdAt: now,
  });
  await flagTwins(ctx, computed.duplicateOf);
  if (rule) await ctx.db.patch(rule._id, { hits: rule.hits + 1 });

  return { id, flags, needsReview, duplicateOf: computed.duplicateOf };
}
