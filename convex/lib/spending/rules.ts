import type { Id } from "../../_generated/dataModel";
import type { RuleMatch, RuleStatus, TxnType } from "../../spending/validators";

/** The rule fields that matching needs. A `merchantRules` doc fits this. */
export interface MatchableRule {
  match: RuleMatch;
  pattern: string;
  sourceId?: Id<"fundingSources">;
  priority: number;
  categoryId: Id<"categories">;
  setType?: TxnType;
  setExcluded?: boolean;
  /** Missing means active (plain objects in tests). */
  status?: RuleStatus;
}

export interface MatchableRow {
  merchantKey: string;
  sourceId: Id<"fundingSources">;
}

/**
 * True when the rule's pattern matches the key. Matches are on whole words:
 *
 *   exact    "GRAB"  matches "GRAB" only
 *   prefix   "GRAB"  matches "GRAB" and "GRAB FOOD", not "GRABBER"
 *   contains "FOOD"  matches "GRAB FOOD SG", not "FOODPANDA"
 */
export function ruleMatches(rule: Pick<MatchableRule, "match" | "pattern">, key: string): boolean {
  const pattern = rule.pattern.trim();
  if (pattern.length === 0) return false;
  switch (rule.match) {
    case "exact":
      return key === pattern;
    case "prefix":
      return key === pattern || key.startsWith(`${pattern} `);
    case "contains":
      return ` ${key} `.includes(` ${pattern} `);
  }
}

/**
 * Picks the rule for a row: suggested (not yet approved) rules and rules
 * limited to another source are skipped;
 * then the highest priority wins, then the longest pattern, then an exact
 * match over a prefix over a contains. Returns null when nothing matches.
 */
export function matchRule<R extends MatchableRule>(
  rules: readonly R[],
  row: MatchableRow,
): R | null {
  let best: R | null = null;
  for (const rule of rules) {
    if (rule.status === "suggested") continue;
    if (rule.sourceId !== undefined && rule.sourceId !== row.sourceId) continue;
    if (!ruleMatches(rule, row.merchantKey)) continue;
    if (best === null || compareRules(rule, best) < 0) best = rule;
  }
  return best;
}

const MATCH_RANK: Record<RuleMatch, number> = { exact: 0, prefix: 1, contains: 2 };

/** Negative when `a` should win over `b`. */
function compareRules(a: MatchableRule, b: MatchableRule): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  // A rule limited to one source is more specific than a global one.
  const aScoped = a.sourceId !== undefined ? 0 : 1;
  const bScoped = b.sourceId !== undefined ? 0 : 1;
  if (aScoped !== bScoped) return aScoped - bScoped;
  if (a.pattern.length !== b.pattern.length) return b.pattern.length - a.pattern.length;
  return MATCH_RANK[a.match] - MATCH_RANK[b.match];
}
