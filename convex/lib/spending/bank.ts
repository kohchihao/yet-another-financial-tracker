import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { PaymentMethod, RuleMatch, TxnType } from "../../spending/validators";
import { insertCategory, listCategories } from "./catalog";
import { normalisePattern } from "./merchant";

/**
 * Bank account rows (part 12). A bank statement mixes real spending
 * (PayNow to a shop, GIRO bills) with money that must not count twice:
 * paying a card bill (the card rows already count) and moving money
 * between Marcus's own accounts.
 */

const PAYNOW_TEXT = /\bPAY\s?NOW\b/i;
const GIRO_TEXT = /\bGIRO\b/i;
const TRANSFER_TEXT = /\b(FAST|FUNDS?\s+TRANSFER|FUNDS?\s+TRF|TRANSFER|TRF|IBG|MEPS)\b/i;

/**
 * How a bank row was paid, from its text. PayNow wins over "transfer"
 * ("PAYNOW TRANSFER TO …"); GIRO over transfer. Anything else is "other".
 */
export function detectBankMethod(description: string): PaymentMethod {
  if (PAYNOW_TEXT.test(description)) return "paynow";
  if (GIRO_TEXT.test(description)) return "giro";
  if (TRANSFER_TEXT.test(description)) return "transfer";
  return "other";
}

export interface BankRuleSeed {
  match: RuleMatch;
  pattern: string;
  setType: Extract<TxnType, "bill_payment" | "own_transfer">;
}

/**
 * Seeded for each new bank account, limited to that account. Marcus
 * confirms the texts against one real statement and edits a pattern on the
 * Rules tab when his bank prints it differently.
 */
export const BANK_RULE_SEEDS: readonly BankRuleSeed[] = [
  { match: "contains", pattern: "BILL PAYMENT", setType: "bill_payment" },
  { match: "contains", pattern: "OWN ACCOUNT", setType: "own_transfer" },
];

/** Above review and seed rules (0–10), so a merchant rule cannot undo an exclusion. */
export const BANK_RULE_PRIORITY = 50;

const TRANSFER_CATEGORY = "Transfers";

/** The first active "transfer" category, or a new "Transfers" one. */
async function transferCategory(ctx: MutationCtx, userId: Id<"users">): Promise<Id<"categories">> {
  const categories = await listCategories(ctx, userId, { includeArchived: true });
  const active = categories.find((c) => c.kind === "transfer" && c.archivedAt === undefined);
  if (active) return active._id;
  const named = categories.find((c) => c.name.toLowerCase() === TRANSFER_CATEGORY.toLowerCase());
  if (named) {
    if (named.archivedAt !== undefined) await ctx.db.patch(named._id, { archivedAt: undefined });
    return named._id;
  }
  return insertCategory(ctx, userId, { name: TRANSFER_CATEGORY, kind: "transfer" });
}

/**
 * Adds the bill payment and own-transfer exclusion rules for one bank
 * account. Patterns the account already has a rule for are skipped, so it
 * is safe to run again. Returns the patterns added.
 */
export async function seedBankRules(
  ctx: MutationCtx,
  userId: Id<"users">,
  source: Pick<Doc<"fundingSources">, "_id" | "kind">,
): Promise<string[]> {
  if (source.kind !== "bank_account") return [];
  const added: string[] = [];
  let categoryId: Id<"categories"> | null = null;
  for (const seed of BANK_RULE_SEEDS) {
    const pattern = normalisePattern(seed.pattern);
    const existing = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_pattern", (q) => q.eq("userId", userId).eq("pattern", pattern))
      .take(50);
    if (existing.some((rule) => rule.sourceId === source._id)) continue;
    categoryId ??= await transferCategory(ctx, userId);
    await ctx.db.insert("merchantRules", {
      userId,
      match: seed.match,
      pattern,
      sourceId: source._id,
      categoryId,
      setType: seed.setType,
      setExcluded: true,
      priority: BANK_RULE_PRIORITY,
      origin: "seed",
      status: "active",
      hits: 0,
      createdAt: Date.now(),
    });
    added.push(pattern);
  }
  return added;
}
