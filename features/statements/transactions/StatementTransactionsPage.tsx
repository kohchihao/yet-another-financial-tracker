'use client';

import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Download, MoreHorizontal, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useStatementTransactionsViewModel, type SortKey } from './useStatementTransactionsViewModel';
import { cn } from '@/lib/utils';
import { FlagPill } from '@/features/statements/components/FlagPill';
import { PrivacyButton } from '@/features/privacy/PrivacyButton';
import { NoStatements, TONE } from '@/features/statements/spending/SpendingPage';

type Vm = Extract<ReturnType<typeof useStatementTransactionsViewModel>, { rows: unknown }>;
type Row = Vm['rows'][number];

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  active = value !== '',
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Filled chip on mobile: a filter is set. */
  active?: boolean;
  className?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(
        'h-8 shrink-0 rounded-md border bg-transparent px-2 text-sm text-foreground max-md:h-9 max-md:rounded-full max-md:px-3',
        active && 'max-md:border-foreground max-md:bg-foreground max-md:text-background',
        className,
      )}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value} className="bg-background text-foreground">
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Filters({ vm }: { vm: Vm }) {
  return (
    <div className="flex flex-wrap items-center gap-2 max-md:flex-col max-md:items-stretch">
      <Input
        aria-label="Search"
        placeholder="Search merchant or amount"
        value={vm.filters.search}
        onChange={(e) => vm.setSearch(e.target.value)}
        className="md:w-64 max-md:h-10"
      />
      {/* Mobile: chips scroll sideways; contain keeps their width from stretching the page. */}
      <div className="flex gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:pb-1 max-md:[contain:inline-size]">
        <Select label="Month" value={vm.filters.month} options={vm.monthOptions} onChange={vm.setMonth} />
        <Select label="Card" value={vm.filters.cardId} options={vm.cardOptions} onChange={vm.setCard} />
        <Select label="Statement" value={vm.filters.statementId} options={vm.statementOptions} onChange={vm.setStatement} />
        <Select label="Category" value={vm.filters.category} options={vm.categoryOptions} onChange={vm.setCategory} />
        <label
          className={cn(
            'flex h-8 shrink-0 items-center gap-2 rounded-md border border-dashed px-3 text-sm max-md:h-9 max-md:rounded-full max-md:border-solid',
            vm.filters.flaggedOnly && 'max-md:border-foreground',
          )}
        >
          <Checkbox checked={vm.filters.flaggedOnly} onCheckedChange={vm.setFlaggedOnly} />
          <span className="max-md:hidden">Flagged only</span>
          <span className="md:hidden">Flagged</span>
        </label>
        <Select label="Sort" value={vm.sort} options={vm.sortOptions} onChange={vm.setSort} active={false} className="md:hidden" />
      </div>
      <p className="ml-auto text-xs text-muted-foreground max-md:hidden">{vm.sortLabel}</p>
    </div>
  );
}

function CategoryMenu({ vm, row, compact }: { vm: Vm; row: Row; compact?: boolean }) {
  return (
    <DropdownMenu modal={false} onOpenChange={row.onCategoryMenu}>
      <DropdownMenuTrigger
        aria-label={`Category for ${row.description}: ${row.category}`}
        render={
          compact ? (
            <button type="button" className="inline-flex items-center gap-0.5 underline decoration-dotted underline-offset-2" />
          ) : (
            <Button variant="outline" size="xs" />
          )
        }
      >
        {row.category}
        <ChevronDown className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuCheckboxItem checked={vm.applyToMerchant} onCheckedChange={vm.setApplyToMerchant}>
          <span>
            Apply to every <span className="font-medium">{row.merchant}</span> row and future imports
          </span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {vm.categories.map((category) => (
          <DropdownMenuItem key={category} onClick={() => row.chooseCategory(category)}>
            {category}
            {category === row.category && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Non-modal: no scroll lock, so opening a row's menu doesn't shift the page.
function RowMenu({ row }: { row: Row }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={`Actions for ${row.description}`}
        render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={row.toggleExcluded}>
          {row.excluded ? 'Include in totals' : 'Exclude from totals'}
        </DropdownMenuItem>
        {row.flags.map((f) => (
          <DropdownMenuItem key={f.flag} onClick={f.dismiss}>
            Dismiss “{f.label}” flag
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Flags({ row }: { row: Row }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.excluded && <Badge variant="outline">Excluded</Badge>}
      {row.flags.map((f) => (
        <FlagPill key={f.flag} flag={f.flag} label={f.label} />
      ))}
    </div>
  );
}

const amountClass = (row: Row) =>
  cn('text-right tabular-nums whitespace-nowrap', row.excluded ? 'line-through' : row.isFee && TONE.bad);

function SortHead({ vm, sortKey, label, className }: { vm: Vm; sortKey: SortKey; label: string; className?: string }) {
  const direction = vm.sortDirection(sortKey);
  const Icon = direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown;
  return (
    <TableHead
      className={className}
      aria-sort={direction ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <button type="button" onClick={() => vm.toggleSort(sortKey)} className="inline-flex items-center gap-1">
        {label}
        <Icon className={cn('size-3.5', !direction && 'text-muted-foreground/60')} />
      </button>
    </TableHead>
  );
}

function DesktopTable({ vm }: { vm: Vm }) {
  return (
    <div className="hidden overflow-hidden rounded-lg border md:block">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="w-8">
              <Checkbox aria-label="Select all rows on this page" checked={vm.allSelected} onCheckedChange={vm.toggleAll} />
            </TableHead>
            <SortHead vm={vm} sortKey="date" label="Txn date" />
            <TableHead>Posted</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Card</TableHead>
            <SortHead vm={vm} sortKey="amount" label="Amount" className="text-right" />
            <TableHead>Flag</TableHead>
            <TableHead className="w-8">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {vm.rows.map((row) => (
            <TableRow
              key={row.id}
              data-state={row.isSelected ? 'selected' : undefined}
              className={cn(row.excluded && 'text-muted-foreground')}
            >
              <TableCell>
                <Checkbox aria-label={`Select ${row.description}`} checked={row.isSelected} onCheckedChange={row.toggleSelected} />
              </TableCell>
              <TableCell>{row.date}</TableCell>
              <TableCell className="text-muted-foreground">{row.posted}</TableCell>
              <TableCell className="max-w-72 truncate" title={row.description}>
                {row.description}
                {row.foreign && <span className="text-muted-foreground"> · {row.foreign}</span>}
              </TableCell>
              <TableCell>
                <CategoryMenu vm={vm} row={row} />
              </TableCell>
              <TableCell className="text-muted-foreground">{row.type}</TableCell>
              <TableCell className="text-muted-foreground">{row.card}</TableCell>
              <TableCell className={amountClass(row)}>{row.amount}</TableCell>
              <TableCell>
                <Flags row={row} />
              </TableCell>
              <TableCell>
                <RowMenu row={row} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function MobileList({ vm }: { vm: Vm }) {
  return (
    <ul className="divide-y md:hidden">
      {vm.rows.map((row) => (
        <li key={row.id} className={cn('flex gap-3 py-3', row.excluded && 'text-muted-foreground')}>
          <Checkbox className="mt-1" aria-label={`Select ${row.description}`} checked={row.isSelected} onCheckedChange={row.toggleSelected} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-3">
              <span className="font-medium">{row.description}</span>
              <span className={amountClass(row)}>{row.amount}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {row.date} · <CategoryMenu vm={vm} row={row} compact /> · {row.card}
                {row.foreign && ` · ${row.foreign}`}
              </p>
              <RowMenu row={row} />
            </div>
            {(row.excluded || row.flags.length > 0) && <Flags row={row} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

function BulkBar({ vm }: { vm: Vm }) {
  return (
    <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
      <span className="font-medium">{vm.bulk.label}</span>
      <Select
        label="Category for selected rows"
        value={vm.bulk.category}
        options={[{ value: '', label: 'Set category…' }, ...vm.categories.map((c) => ({ value: c, label: c }))]}
        onChange={vm.bulk.setCategory}
        active={false}
      />
      <Button size="sm" onClick={vm.bulk.apply} disabled={!vm.bulk.canApply}>
        Apply
      </Button>
      <Button size="sm" variant="ghost" onClick={vm.bulk.clear}>
        Clear
      </Button>
    </div>
  );
}

function Kpis({ vm }: { vm: Vm }) {
  const k = vm.kpis;
  return (
    <div className="hidden gap-3 md:grid md:grid-cols-4">
      {[
        { label: 'Shown total', value: k.shown },
        { label: 'Rows', value: k.rows },
        { label: 'Fees and FX', value: k.fees, tone: k.hasFees && TONE.bad },
        { label: 'Needs a look', value: k.flagged, tone: k.hasFlagged && TONE.warn },
      ].map((stat) => (
        <Card key={stat.label} size="sm">
          <CardContent className="space-y-0.5">
            <p className="text-xs text-muted-foreground">{stat.label}</p>
            <p className={cn('text-lg font-semibold tabular-nums', stat.tone)}>{stat.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** What was imported for the selected statement, to compare with the original file. */
function StatementSummary({ statement: s }: { statement: NonNullable<Vm['statement']> }) {
  return (
    <section aria-label="Statement details" className="space-y-3 rounded-lg border px-4 py-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm md:grid-cols-5">
        {[
          { label: 'File', value: s.file, wide: true },
          { label: 'Period', value: s.period },
          { label: 'Rows imported', value: s.rows },
          { label: 'Imported total', value: s.importedTotal },
          ...(s.printedTotal ? [{ label: 'Printed total', value: s.printedTotal }] : []),
        ].map((item) => (
          <div key={item.label} className={cn('min-w-0', 'wide' in item && 'max-md:col-span-2')}>
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="font-medium break-words tabular-nums">{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className={cn('text-xs', s.printedTotal ? (s.matches ? TONE.good : TONE.bad) : 'text-muted-foreground')}>
        {!s.printedTotal
          ? 'Backfilled from a spreadsheet, so there is no printed total to check against. The period is taken from the row dates.'
          : s.matches
            ? 'Imported rows add up to the printed total.'
            : `Imported rows differ from the printed total by ${s.difference}.`}
      </p>
    </section>
  );
}

function Pager({ vm }: { vm: Vm }) {
  const p = vm.pager;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{p.label}</p>
      <div className="flex items-center gap-2 text-sm">
        <Button variant="outline" size="sm" onClick={p.previous} disabled={!p.canPrevious}>
          Previous
        </Button>
        <span>{p.page}</span>
        <Button variant="outline" size="sm" onClick={p.next} disabled={!p.canNext}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function StatementTransactionsPage() {
  const vm = useStatementTransactionsViewModel();
  if (vm.status === 'loading') return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (vm.status === 'empty') {
    return (
      <div className="w-full px-4 py-6">
        <NoStatements />
      </div>
    );
  }
  return (
    <div className="w-full space-y-4 px-4 py-6">
      <div className="flex items-start justify-between gap-3">
        <div className="max-md:hidden">
          <h1 className="text-xl font-semibold">Transactions</h1>
          <p className="text-sm text-muted-foreground">{vm.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 max-md:ml-auto">
          <PrivacyButton />
          <Button variant="outline" size="sm" onClick={vm.exportCsv}>
            <Download className="mr-1 h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>
      <Kpis vm={vm} />
      <Filters vm={vm} />
      {vm.statement && <StatementSummary statement={vm.statement} />}
      <div className="flex justify-between text-sm md:hidden">
        <span className="text-muted-foreground">{vm.summary.rows}</span>
        <span className="font-semibold tabular-nums">{vm.summary.total}</span>
      </div>
      {vm.notice && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
          {vm.notice}
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={vm.dismissNotice}>
            <X />
          </Button>
        </div>
      )}
      {vm.bulk.count > 0 && <BulkBar vm={vm} />}
      {vm.rows.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No transactions match these filters</CardTitle>
            <CardDescription>Try another month, card, statement or category, or change the search.</CardDescription>
            <CardAction>
              <Button variant="outline" size="sm" onClick={vm.clearFilters}>
                Clear filters
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      ) : (
        <>
          <DesktopTable vm={vm} />
          <MobileList vm={vm} />
          <Pager vm={vm} />
        </>
      )}
    </div>
  );
}
