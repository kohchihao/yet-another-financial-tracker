"use client";

import { useConvex, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import { dayLabel, FLAG_LABELS, formatSgd } from "@/features/statements/lib/format";
import { toRowView } from "@/features/statements/lib/rowView";
import { CATEGORIES, isOutgoingKind, type Category } from "@/features/statements/lib/schema";
import { useLastDefined } from "@/hooks/useLastDefined";
import { useRequest } from "@/hooks/useRequest";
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
import type { SortKey } from "./filterState";
import { useRowActions, type Notice } from "./useRowActions";
import { useTransactionFilters } from "./useTransactionFilters";

/** The loaded view model. Components take the part they show, for example `TransactionsView["pager"]`. */
export type TransactionsView = Extract<ReturnType<typeof useStatementTransactionsViewModel>, { rows: unknown }>;
export type TransactionRow = TransactionsView["rows"][number];

export function useStatementTransactionsViewModel() {
  const convex = useConvex();
  const mask = createMask(usePrivacy().isPrivate);
  const exporting = useRequest();
  // The notice shows the newest result, so a row change clears an earlier export error.
  const actions = useRowActions(exporting.dismissError);
  // A new filter, sort or page starts with nothing selected.
  const { args, page, goTo, toggleSort, ...filters } = useTransactionFilters(actions.clearSelected);

  const result = useQuery(api.statements.transactions, { ...args, page });
  // Keep the last result on screen while the next filter or page loads.
  const data = useLastDefined(result);
  if (!data) return { status: "loading" as const };

  const money = (cents: number) => mask.sgd(formatSgd(cents));
  const { sort } = filters;

  const rows = data.rows.map((row) => ({
    ...toRowView(row, money),
    id: row.id,
    posted: row.postDate ? dayLabel(row.postDate) : "—",
    merchant: row.merchantKey,
    type: KIND_LABELS[row.kind],
    excluded: row.excluded,
    /** Payments, refunds and cashback are never in a total, so they can't be put back in one. */
    canExclude: isOutgoingKind(row.kind),
    flags: row.flags.map((flag) => ({
      flag,
      label: FLAG_LABELS[flag],
      dismiss: () => actions.dismissFlag(row.id, flag),
    })),
    isSelected: actions.selected.includes(row.id),
    toggleSelected: () => actions.toggleSelected(row.id),
    /** Each opened category menu starts with "apply to merchant" unticked. */
    onCategoryMenu: (open: boolean) => open && actions.setApplyToMerchant(false),
    chooseCategory: (category: Category) => actions.chooseCategory(row, category),
    toggleExcluded: () => actions.setExcluded(row.id, !row.excluded),
  }));
  // Only what is on the page counts: a ticked row can leave it, for example once its last flag is dismissed.
  const selectedIds = rows.filter((row) => row.isSelected).map((row) => row.id);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;
  const notice: Notice | null = exporting.error === null ? actions.notice : { kind: "error", text: exporting.error };

  return {
    status: data.hasStatements ? ("ready" as const) : ("empty" as const),
    /** The rows on screen are from before the last filter, sort or page. The new ones are loading. */
    isRefreshing: result === undefined,
    subtitle: data.statement
      ? "Every row of one statement. Payments and refunds are listed, but left out of the total."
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
    notice,
    dismissNotice: () => {
      exporting.dismissError();
      actions.dismissNotice();
    },

    selection: {
      allSelected,
      toggleAll: () => actions.select(allSelected ? [] : rows.map((row) => row.id)),
    },
    bulk: {
      count: selectedIds.length,
      label: `${plural(selectedIds.length, "row")} selected`,
      category: actions.bulkCategory as string,
      categoryOptions: categoryOptions("Set category…"),
      setCategory: (category: string) => actions.setBulkCategory(category as Category | ""),
      applying: actions.applyingBulk,
      canApply: actions.canApplyBulk,
      apply: () => void actions.applyBulkCategory(selectedIds),
      clear: actions.clearSelected,
    },

    pager: {
      label: `Showing ${data.pageStart + 1}–${data.pageStart + rows.length} of ${data.total} · ${money(data.pageCents)} on this page`,
      page: `Page ${data.page} of ${data.pageCount}`,
      canPrevious: data.page > 1,
      canNext: data.page < data.pageCount,
      previous: () => goTo(data.page - 1),
      next: () => goTo(data.page + 1),
    },

    exporting: exporting.running,
    exportCsv: () =>
      void exporting.run(async () => {
        const all = await convex.query(api.statements.exportTransactions, args);
        if (!all) throw new ConvexError("You're signed out. Sign in again to export.");
        downloadCsv(exportFilename(data, args), transactionsCsv(all));
      }),
  };
}
