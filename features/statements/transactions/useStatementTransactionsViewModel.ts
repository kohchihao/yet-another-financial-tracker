"use client";

import { useConvex, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import { dayLabel, FLAG_LABELS, formatSgd } from "@/features/statements/lib/format";
import { toRowView } from "@/features/statements/lib/rowView";
import { CATEGORIES, type Category } from "@/features/statements/lib/schema";
import { downloadCsv } from "@/lib/downloadFile";
import {
  categoryOptions,
  exportFilename,
  filterOptions,
  KIND_LABELS,
  plural,
  SORTS,
  statementView,
  transactionsCsv,
} from "./transactionsView";
import { useRowActions } from "./useRowActions";
import { useTransactionFilters, type SortKey } from "./useTransactionFilters";

/** The loaded view model. Components take the part they show, for example `TransactionsView["pager"]`. */
export type TransactionsView = Extract<ReturnType<typeof useStatementTransactionsViewModel>, { rows: unknown }>;
export type TransactionRow = TransactionsView["rows"][number];

export function useStatementTransactionsViewModel() {
  const convex = useConvex();
  const mask = createMask(usePrivacy().isPrivate);
  const actions = useRowActions();
  // A new filter, sort or page starts with nothing selected.
  const { args, page, goTo, toggleSort, ...filters } = useTransactionFilters(() => actions.setSelected([]));

  const result = useQuery(api.statements.transactions, { ...args, page });
  // Keep the last result on screen while the next filter or page loads.
  const [last, setLast] = useState(result);
  if (result !== undefined && result !== last) setLast(result);
  const data = result ?? last;
  if (!data) return { status: "loading" as const };

  const money = (cents: number) => mask.sgd(formatSgd(cents));
  const { sort } = filters;
  const { selected, setSelected } = actions;

  const rows = data.rows.map((row) => ({
    ...toRowView(row, money),
    id: row.id,
    posted: row.postDate ? dayLabel(row.postDate) : "—",
    merchant: row.merchantKey,
    type: KIND_LABELS[row.kind],
    excluded: row.excluded,
    flags: row.flags.map((flag) => ({
      flag,
      label: FLAG_LABELS[flag],
      dismiss: () => actions.dismissFlag(row.id, flag),
    })),
    isSelected: selected.includes(row.id),
    toggleSelected: () => actions.toggleSelected(row.id),
    /** Each opened category menu starts with "apply to merchant" unticked. */
    onCategoryMenu: (open: boolean) => open && actions.setApplyToMerchant(false),
    chooseCategory: (category: Category) => actions.chooseCategory(row, category),
    toggleExcluded: () => actions.setExcluded(row.id, !row.excluded),
  }));
  const allSelected = rows.length > 0 && rows.every((row) => row.isSelected);

  return {
    status: data.hasStatements ? ("ready" as const) : ("empty" as const),
    subtitle: data.statement
      ? "Every row of one statement, payments and refunds included."
      : `Outgoing from ${plural(data.cards.length, "card")}. Payments and refunds are left out.`,
    /** Set while filtered by one statement. */
    statement: data.statement && statementView(data.statement, money),
    kpis: {
      shown: money(data.shownCents),
      rows: String(data.total),
      fees: money(data.feesCents),
      hasFees: data.feesCents > 0,
      flagged: `${data.flaggedCount} flagged`,
      hasFlagged: data.flaggedCount > 0,
    },
    summary: { rows: plural(data.total, "row"), total: money(data.shownCents) },

    filters: {
      ...filters,
      ...filterOptions(data),
      sortOptions: SORTS.map(({ value, short }) => ({ value, label: short })),
      sortLabel: SORTS.find((s) => s.value === sort)!.label,
    },
    sorting: {
      toggle: toggleSort,
      direction: (key: SortKey) => (sort.startsWith(key) ? (sort.endsWith("asc") ? "asc" : "desc") : null),
    },

    rows,
    categoryMenu: {
      categories: CATEGORIES,
      applyToMerchant: actions.applyToMerchant,
      setApplyToMerchant: actions.setApplyToMerchant,
    },
    notice: actions.notice,
    dismissNotice: actions.dismissNotice,

    selection: {
      allSelected,
      toggleAll: () => setSelected(allSelected ? [] : rows.map((row) => row.id)),
    },
    bulk: {
      count: selected.length,
      label: `${plural(selected.length, "row")} selected`,
      category: actions.bulkCategory as string,
      categoryOptions: categoryOptions("Set category…"),
      setCategory: (category: string) => actions.setBulkCategory(category as Category | ""),
      canApply: actions.bulkCategory !== "",
      apply: actions.applyBulkCategory,
      clear: () => setSelected([]),
    },

    pager: {
      label: `Showing ${data.pageStart + 1}–${data.pageStart + rows.length} of ${data.total} · ${money(data.pageCents)} on this page`,
      page: `Page ${data.page} of ${data.pageCount}`,
      canPrevious: data.page > 1,
      canNext: data.page < data.pageCount,
      previous: () => goTo(data.page - 1),
      next: () => goTo(data.page + 1),
    },

    exportCsv: async () => {
      const all = await convex.query(api.statements.exportTransactions, args);
      if (all) downloadCsv(exportFilename(data, args), transactionsCsv(all));
    },
  };
}
