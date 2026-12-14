"use client";

import { useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";

export interface SpendingLookups {
  categories: Doc<"categories">[];
  sources: Doc<"fundingSources">[];
  categoryById: Map<string, Doc<"categories">>;
  sourceById: Map<string, Doc<"fundingSources">>;
  /** Category id → name, archived categories included (old rows can point at them). */
  categoryNames: Map<string, string>;
  ready: boolean;
}

/** Categories and sources by id, for names and card labels on every spending page. */
export function useSpendingLookups(): SpendingLookups {
  const allCategories = useQuery(api.spending.categories.list, { includeArchived: true });
  const allSources = useQuery(api.spending.sources.list, { includeArchived: true });

  return useMemo(() => {
    const categoryList = allCategories ?? [];
    const sourceList = allSources ?? [];
    return {
      categories: categoryList.filter((c) => c.archivedAt === undefined),
      sources: sourceList.filter((s) => s.archivedAt === undefined),
      categoryById: new Map(categoryList.map((c) => [c._id as string, c])),
      sourceById: new Map(sourceList.map((s) => [s._id as string, s])),
      categoryNames: new Map(categoryList.map((c) => [c._id as string, c.name])),
      ready: allCategories !== undefined && allSources !== undefined,
    };
  }, [allCategories, allSources]);
}
