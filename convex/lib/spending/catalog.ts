import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { CategoryKind, SourceKind } from "../../spending/validators";
import { isIsoMonth } from "./dates";

/**
 * Shared logic for funding sources and categories. Used by the UI
 * mutations, the seed and (later) the MCP tools, so every path checks the
 * same rules.
 */

/** A user has a few sources and a few dozen categories at most. */
export const MAX_SOURCES = 50;
export const MAX_CATEGORIES = 200;

export interface SourceInput {
  name: string;
  kind: SourceKind;
  issuer: string;
  last4?: string;
  statementDay?: number;
  activeFromMonth?: string;
}

export interface CategoryInput {
  name: string;
  kind?: CategoryKind;
  color?: string;
}

const CHART_COLORS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"];

export function cleanName(name: string, label: string, max = 60): string {
  const cleaned = name.replace(/\s+/g, " ").trim();
  if (cleaned.length === 0 || cleaned.length > max) {
    throw new ConvexError(`${label} must be 1–${max} characters.`);
  }
  return cleaned;
}

/** Validates the optional source fields. Never accepts a full card number. */
export function assertValidSourceFields(
  input: Partial<Pick<SourceInput, "last4" | "statementDay" | "activeFromMonth">>,
): void {
  if (input.last4 !== undefined && !/^\d{4}$/.test(input.last4)) {
    throw new ConvexError("last4 must be exactly 4 digits. Never store the full number.");
  }
  if (
    input.statementDay !== undefined &&
    (!Number.isInteger(input.statementDay) || input.statementDay < 1 || input.statementDay > 31)
  ) {
    throw new ConvexError("statementDay must be a whole number from 1 to 31.");
  }
  if (input.activeFromMonth !== undefined && !isIsoMonth(input.activeFromMonth)) {
    throw new ConvexError("activeFromMonth must be YYYY-MM.");
  }
}

export async function listSources(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Promise<Doc<"fundingSources">[]> {
  const rows = await ctx.db
    .query("fundingSources")
    .withIndex("by_userId_and_order", (q) => q.eq("userId", userId))
    .take(MAX_SOURCES);
  return includeArchived ? rows : rows.filter((row) => row.archivedAt === undefined);
}

export async function listCategories(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Promise<Doc<"categories">[]> {
  const rows = await ctx.db
    .query("categories")
    .withIndex("by_userId_and_order", (q) => q.eq("userId", userId))
    .take(MAX_CATEGORIES);
  return includeArchived ? rows : rows.filter((row) => row.archivedAt === undefined);
}

/** Finds a source by name, case-insensitive, archived ones included. */
export async function findSourceByName(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  name: string,
): Promise<Doc<"fundingSources"> | null> {
  const wanted = name.trim().toLowerCase();
  const all = await listSources(ctx, userId, { includeArchived: true });
  return all.find((row) => row.name.toLowerCase() === wanted) ?? null;
}

/** Finds a category by name, case-insensitive, archived ones included. */
export async function findCategoryByName(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  name: string,
): Promise<Doc<"categories"> | null> {
  const wanted = name.replace(/\s+/g, " ").trim().toLowerCase();
  const all = await listCategories(ctx, userId, { includeArchived: true });
  return all.find((row) => row.name.toLowerCase() === wanted) ?? null;
}

export async function insertSource(
  ctx: MutationCtx,
  userId: Id<"users">,
  input: SourceInput,
): Promise<Id<"fundingSources">> {
  const name = cleanName(input.name, "Source name");
  const issuer = cleanName(input.issuer, "Issuer");
  assertValidSourceFields(input);
  const existing = await listSources(ctx, userId, { includeArchived: true });
  if (existing.length >= MAX_SOURCES) {
    throw new ConvexError(`You can have at most ${MAX_SOURCES} sources.`);
  }
  if (existing.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
    throw new ConvexError(`A source named "${name}" already exists.`);
  }
  const order = existing.reduce((max, row) => Math.max(max, row.order), -1) + 1;
  return ctx.db.insert("fundingSources", {
    userId,
    name,
    kind: input.kind,
    issuer,
    last4: input.last4,
    statementDay: input.statementDay,
    activeFromMonth: input.activeFromMonth,
    order,
  });
}

export async function insertCategory(
  ctx: MutationCtx,
  userId: Id<"users">,
  input: CategoryInput,
): Promise<Id<"categories">> {
  const name = cleanName(input.name, "Category name", 40);
  const existing = await listCategories(ctx, userId, { includeArchived: true });
  if (existing.length >= MAX_CATEGORIES) {
    throw new ConvexError(`You can have at most ${MAX_CATEGORIES} categories.`);
  }
  if (existing.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
    throw new ConvexError(`A category named "${name}" already exists.`);
  }
  const order = existing.reduce((max, row) => Math.max(max, row.order), -1) + 1;
  const active = existing.filter((row) => row.archivedAt === undefined).length;
  return ctx.db.insert("categories", {
    userId,
    name,
    kind: input.kind ?? "spend",
    color: input.color ?? CHART_COLORS[active % CHART_COLORS.length],
    order,
  });
}

/**
 * Sets the order of the active rows to the order of `ids` (0..n-1).
 * `ids` must hold every active row exactly once. Archived rows move after
 * them and keep their relative order.
 */
export async function applyOrder(
  ctx: MutationCtx,
  current: Array<{ _id: Id<"fundingSources"> | Id<"categories">; order: number; archivedAt?: number }>,
  ids: Array<Id<"fundingSources"> | Id<"categories">>,
): Promise<void> {
  const active = current.filter((row) => row.archivedAt === undefined);
  const activeIds = new Set<string>(active.map((row) => row._id));
  const given = new Set<string>(ids);
  if (
    given.size !== ids.length ||
    given.size !== activeIds.size ||
    ![...given].every((id) => activeIds.has(id))
  ) {
    throw new ConvexError("Reorder needs every active item exactly once.");
  }
  const archived = current
    .filter((row) => row.archivedAt !== undefined)
    .sort((a, b) => a.order - b.order);
  const next = [...ids, ...archived.map((row) => row._id)];
  for (const [order, id] of next.entries()) {
    const row = current.find((r) => r._id === id)!;
    if (row.order !== order) await ctx.db.patch(id, { order });
  }
}
