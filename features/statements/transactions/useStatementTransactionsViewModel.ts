'use client';

import { useConvex, useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useState } from 'react';
import { usePrivacy } from '@/features/privacy/PrivacyContext';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { csvAmount, downloadCsv, toCsv } from '@/features/statements/lib/csv';
import { dayLabel, FLAG_LABELS, formatForeign, formatSgd, monthLabel, periodLabel } from '@/features/statements/lib/format';
import { CATEGORIES, OUTGOING_KINDS, type Category, type RowKind } from '@/features/statements/lib/schema';

export type Sort = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
export type SortKey = 'date' | 'amount';

// `label` is the desktop caption, `short` the mobile sort chip.
const SORTS: { value: Sort; label: string; short: string }[] = [
  { value: 'date_desc', label: 'Sorted by date, newest first', short: 'Newest first' },
  { value: 'date_asc', label: 'Sorted by date, oldest first', short: 'Oldest first' },
  { value: 'amount_desc', label: 'Sorted by amount, largest first', short: 'Largest first' },
  { value: 'amount_asc', label: 'Sorted by amount, smallest first', short: 'Smallest first' },
];

const KIND_LABELS: Record<RowKind, string> = {
  purchase: 'Purchase',
  fee: 'Fee',
  interest: 'Interest',
  payment: 'Payment',
  refund: 'Refund',
  cashback: 'Cashback',
};

const NO_FILTERS = { search: '', month: '', cardId: '', statementId: '', category: '', flaggedOnly: false };
type Filters = typeof NO_FILTERS;

const isFee = (kind: RowKind) => kind !== 'purchase' && (OUTGOING_KINDS as readonly RowKind[]).includes(kind);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const message = (error: unknown) =>
  error instanceof ConvexError ? String(error.data) : 'Something went wrong. Please try again.';

export function useStatementTransactionsViewModel() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState<Sort>('date_desc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Id<'spendRows'>[]>([]);
  const [applyToMerchant, setApplyToMerchant] = useState(false);
  const [bulkCategory, setBulkCategory] = useState<Category | ''>('');
  const [notice, setNotice] = useState<string | null>(null);
  const { isPrivate, togglePrivacy } = usePrivacy();
  const convex = useConvex();
  const saveCategory = useMutation(api.statements.setCategory);
  const setExcluded = useMutation(api.statements.setExcluded);
  const dismissFlag = useMutation(api.statements.dismissFlag);

  const args = {
    month: filters.month || undefined,
    cardId: (filters.cardId || undefined) as Id<'cards'> | undefined,
    statementId: (filters.statementId || undefined) as Id<'statements'> | undefined,
    category: (filters.category || undefined) as Category | undefined,
    flaggedOnly: filters.flaggedOnly || undefined,
    search: filters.search.trim() || undefined,
    sort,
  };
  const result = useQuery(api.statements.transactions, { ...args, page });
  // Keep the last result on screen while the next filter or page loads.
  const [last, setLast] = useState(result);
  if (result !== undefined && result !== last) setLast(result);
  const data = result ?? last;
  if (!data) return { status: 'loading' as const };

  const money = (cents: number) => (isPrivate ? 'S$****' : formatSgd(cents));
  // A new filter, sort or page starts with nothing selected.
  const goTo = (p: number) => {
    setPage(p);
    setSelected([]);
  };
  const filter = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    goTo(1);
  };
  const sortBy = (value: Sort) => {
    setSort(value);
    goTo(1);
  };
  async function run(action: () => Promise<string | null>) {
    try {
      setNotice(await action());
    } catch (error) {
      setNotice(message(error));
    }
  }

  const cardNames = new Map(data.cards.map((card) => [card.id, `${card.label} ··${card.last4}`]));
  const details = data.statement;
  const difference = details ? details.importedTotalCents - details.printedTotalCents : 0;

  const rows = data.rows.map((row) => ({
    id: row.id,
    date: dayLabel(row.txnDate),
    posted: row.postDate ? dayLabel(row.postDate) : '—',
    description: row.description,
    merchant: row.merchantKey,
    foreign: row.foreign ? formatForeign(row.foreign) : null,
    category: row.category,
    type: KIND_LABELS[row.kind],
    card: `${row.card.label} ··${row.card.last4}`,
    amount: money(row.amountCents),
    isFee: isFee(row.kind),
    excluded: row.excluded,
    flags: row.flags.map((flag) => ({
      flag,
      label: FLAG_LABELS[flag],
      dismiss: () =>
        run(async () => {
          await dismissFlag({ id: row.id, flag });
          return null;
        }),
    })),
    isSelected: selected.includes(row.id),
    toggleSelected: () =>
      setSelected((ids) => (ids.includes(row.id) ? ids.filter((id) => id !== row.id) : [...ids, row.id])),
    /** Each opened category menu starts with "apply to merchant" unticked. */
    onCategoryMenu: (open: boolean) => open && setApplyToMerchant(false),
    chooseCategory: (category: Category) =>
      run(async () => {
        const { updated } = await saveCategory({ ids: [row.id], category, applyToMerchant });
        return applyToMerchant
          ? `${row.merchantKey} is now ${category}: ${plural(updated, 'row')} changed, and agents will use it on future imports.`
          : null;
      }),
    toggleExcluded: () =>
      run(async () => {
        await setExcluded({ id: row.id, excluded: !row.excluded });
        return null;
      }),
  }));

  return {
    status: data.hasStatements ? ('ready' as const) : ('empty' as const),
    isPrivate,
    togglePrivacy,
    subtitle: details
      ? 'Every row of one statement, payments and refunds included.'
      : `Outgoing from ${plural(data.cards.length, 'card')}. Payments and refunds are left out.`,
    /** The selected statement, to check against the original file. */
    statement: details && {
      file: details.filename ?? 'No file name saved',
      period: periodLabel(details.periodStart, details.periodEnd),
      rows: String(details.rowCount),
      importedTotal: money(details.importedTotalCents),
      // A sheet backfill's total was added up from its rows, so comparing the two proves nothing.
      printedTotal: details.sourceKind === 'pdf' ? money(details.printedTotalCents) : null,
      matches: difference === 0,
      difference: money(difference),
    },
    kpis: {
      shown: money(data.shownCents),
      rows: String(data.total),
      fees: money(data.feesCents),
      hasFees: data.feesCents > 0,
      flagged: `${data.flaggedCount} flagged`,
      hasFlagged: data.flaggedCount > 0,
    },
    summary: { rows: plural(data.total, 'row'), total: money(data.shownCents) },

    filters,
    setSearch: (search: string) => filter({ search }),
    // A statement already is one card and period, so it and Month/Card replace each other.
    setMonth: (month: string) => filter({ month, statementId: '' }),
    setCard: (cardId: string) => filter({ cardId, statementId: '' }),
    setStatement: (statementId: string) => filter({ statementId, month: '', cardId: '' }),
    setCategory: (category: string) => filter({ category }),
    setFlaggedOnly: (flaggedOnly: boolean) => filter({ flaggedOnly }),
    clearFilters: () => filter(NO_FILTERS),
    monthOptions: [
      { value: '', label: 'All months' },
      ...data.months.map((value) => ({ value, label: monthLabel(value, true) })),
    ],
    cardOptions: [
      { value: '', label: 'All cards' },
      ...data.cards.map((card) => ({ value: card.id as string, label: cardNames.get(card.id)! })),
    ],
    statementOptions: [
      { value: '', label: 'All statements' },
      ...data.statements.map(({ id, cardId, month }) => ({
        value: id as string,
        label: `${monthLabel(month, true)} · ${cardNames.get(cardId) ?? ''}`,
      })),
    ],
    categoryOptions: [{ value: '', label: 'All categories' }, ...CATEGORIES.map((c) => ({ value: c, label: c }))],
    categories: CATEGORIES,

    sort,
    sortOptions: SORTS.map(({ value, short }) => ({ value, label: short })),
    sortLabel: SORTS.find((s) => s.value === sort)!.label,
    setSort: sortBy,
    /** Header click: newest/largest first, then flips. */
    toggleSort: (key: SortKey) => sortBy(sort === `${key}_desc` ? `${key}_asc` : `${key}_desc`),
    sortDirection: (key: SortKey) => (sort.startsWith(key) ? (sort.endsWith('asc') ? 'asc' : 'desc') : null),

    rows,
    applyToMerchant,
    setApplyToMerchant,
    notice,
    dismissNotice: () => setNotice(null),

    allSelected: rows.length > 0 && rows.every((row) => row.isSelected),
    toggleAll: () => setSelected(rows.every((row) => row.isSelected) ? [] : rows.map((row) => row.id)),
    bulk: {
      count: selected.length,
      label: `${plural(selected.length, 'row')} selected`,
      category: bulkCategory,
      setCategory: (category: string) => setBulkCategory(category as Category | ''),
      canApply: bulkCategory !== '',
      apply: () =>
        run(async () => {
          if (!bulkCategory) return null;
          const { updated } = await saveCategory({ ids: selected, category: bulkCategory });
          setSelected([]);
          return `${plural(selected.length, 'row')} set to ${bulkCategory} (${updated} changed).`;
        }),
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
      const statement = data.statements.find(({ id }) => id === args.statementId);
      const last4 = data.cards.find(({ id }) => id === statement?.cardId)?.last4;
      const suffix = statement ? `-statement-${last4}-${statement.month}` : args.month ? `-${args.month}` : '';
      const all = await convex.query(api.statements.exportTransactions, args);
      if (!all) return;
      downloadCsv(
        `transactions${suffix}.csv`,
        toCsv(
          ['Txn date', 'Post date', 'Description', 'Category', 'Type', 'Card', 'Amount SGD', 'Foreign', 'Flags', 'Excluded'],
          all.map((row) => [
            row.txnDate,
            row.postDate ?? '',
            row.description,
            row.category,
            KIND_LABELS[row.kind],
            `${row.card.label} ${row.card.last4}`,
            csvAmount(row.amountCents),
            row.foreign ? formatForeign(row.foreign) : '',
            row.flags.map((flag) => FLAG_LABELS[flag]).join('; '),
            row.excluded ? 'yes' : '',
          ]),
        ),
      );
    },
  };
}
