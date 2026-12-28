import type { Machine } from "../../../lib/machine";
import type { Id } from "../../../convex/_generated/dataModel";
import type { Category } from "./schema";

type RowId = Id<"spendRows">;
/** The category picked in the bar, which is kept for the next selection. "" is none. */
type Picked = { category: Category | "" };

export type BulkCategoryState =
  | ({ status: "none" } & Picked)
  | ({ status: "selecting"; ids: RowId[] } & Picked)
  | ({ status: "applying"; ids: RowId[]; request: number } & Picked);
export type BulkCategoryEvent =
  | { type: "selected"; ids: RowId[] }
  | { type: "toggled"; id: RowId }
  | { type: "categoryPicked"; category: Category | "" }
  | { type: "cleared" }
  | { type: "submitted"; request: number }
  | { type: "applied"; request: number }
  | { type: "applyFailed"; request: number };

const select = (ids: RowId[], category: Category | ""): BulkCategoryState =>
  ids.length === 0 ? { status: "none", category } : { status: "selecting", ids, category };

export const bulkCategoryMachine: Machine<BulkCategoryState, BulkCategoryEvent> = {
  about: "Ticked rows on the Transactions page, and setting one category for all of them.",
  states: {
    none: "Nothing is ticked, so there is no bar.",
    selecting: "The rows in `ids` are ticked and the bar shows.",
    applying: "Sent. Ticks can't change, but a new filter, sort or page still clears them.",
  },
  initial: { status: "none", category: "" },
  on: {
    none: {
      selected: ({ category }, { ids }) => select(ids, category),
      toggled: ({ category }, { id }) => select([id], category),
    },
    selecting: {
      selected: ({ category }, { ids }) => select(ids, category),
      toggled: ({ ids, category }, { id }) =>
        select(ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id], category),
      categoryPicked: (state, { category }) => ({ ...state, category }),
      cleared: ({ category }) => select([], category),
      submitted: ({ ids, category }, { request }) =>
        category === "" ? null : { status: "applying", ids, category, request },
    },
    applying: {
      cleared: ({ category }) => select([], category),
      applied: (state, { request }) => (request === state.request ? select([], state.category) : null),
      applyFailed: (state, { request }) => (request === state.request ? select(state.ids, state.category) : null),
    },
  },
};
