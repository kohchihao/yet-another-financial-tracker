import { TONE } from "@/features/statements/components/tone";
import { cn } from "@/lib/utils";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

/** What was imported for the selected statement, to compare with the original file. */
export function StatementSummary({ statement: s }: { statement: NonNullable<TransactionsView["statement"]> }) {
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
