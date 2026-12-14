"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ListChecks, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useIsMobile } from "@/hooks/use-mobile";
import { errorText } from "@/lib/spending/errors";
import { sourceLabel } from "@/lib/spending/format";
import { dayLabel, monthLabel } from "@/lib/spending/month";
import { Money } from "../Money";
import { ReviewDialog } from "../review/ReviewDialog";
import { useSpendingLookups } from "../useSpendingLookups";

export function importedBy(statement: Pick<Doc<"statements">, "origin" | "agentLabel">): string {
  if (statement.origin === "backfill") return "Google Sheet";
  if (statement.origin === "manual") return "By hand";
  return statement.agentLabel ? `Agent: ${statement.agentLabel}` : "Agent";
}

export function importedAt(ms: number): string {
  return new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Singapore" }).format(ms);
}

/** Imported statements with Review (that statement only) and Delete (so the file can be imported again). */
export function StatementsTab() {
  const { results, status, loadMore } = usePaginatedQuery(api.spending.statements.list, {}, { initialNumItems: 24 });
  const counts = useQuery(api.spending.review.countsByStatement, {});
  const lookups = useSpendingLookups();
  const isMobile = useIsMobile();
  const [reviewing, setReviewing] = useState<Doc<"statements"> | null>(null);
  const [deleting, setDeleting] = useState<Doc<"statements"> | null>(null);
  const remove = useMutation(api.spending.statements.remove);

  if (status === "LoadingFirstPage" || !lookups.ready) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (results.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No statements yet. An agent imports them from Drive.</p>;
  }

  const name = (s: Doc<"statements">) => `${sourceLabel(lookups.sourceById.get(s.sourceId))} · ${monthLabel(s.statementMonth)}`;
  const toReview = (id: Id<"statements">) => counts?.[id] ?? 0;

  const actions = (s: Doc<"statements">) => (
    <div className="flex justify-end gap-1">
      <Button variant="outline" size="sm" disabled={toReview(s._id) === 0} onClick={() => setReviewing(s)}>
        <ListChecks /> Review
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${name(s)}`} onClick={() => setDeleting(s)}>
        <Trash2 />
      </Button>
    </div>
  );

  return (
    <div className="space-y-3">
      {isMobile ? (
        <ul className="divide-y rounded-xl border">
          {results.map((s) => (
            <li key={s._id} className="space-y-2 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{name(s)}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.rowCount} rows · {importedBy(s)} · {importedAt(s.importedAt)}
                  </p>
                </div>
                <Money cents={s.debitsCents} variant="plain" className="shrink-0 font-medium" />
              </div>
              <div className="flex items-center justify-between">
                {toReview(s._id) > 0 ? <Badge variant="secondary">{toReview(s._id)} to review</Badge> : <span />}
                {actions(s)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Statement</TableHead>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Charges</TableHead>
                <TableHead className="text-right">Credits</TableHead>
                <TableHead>Imported</TableHead>
                <TableHead>To review</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.map((s) => (
                <TableRow key={s._id}>
                  <TableCell className="font-medium">{name(s)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.periodStart ? `${dayLabel(s.periodStart)} – ` : "to "}
                    {dayLabel(s.periodEnd)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{s.rowCount}</TableCell>
                  <TableCell className="text-right">
                    <Money cents={s.debitsCents} variant="plain" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money cents={s.creditsCents} variant="plain" />
                  </TableCell>
                  <TableCell>
                    <span className="block">{importedBy(s)}</span>
                    <span className="text-xs text-muted-foreground">{importedAt(s.importedAt)}</span>
                  </TableCell>
                  <TableCell>{toReview(s._id) > 0 ? <Badge variant="secondary">{toReview(s._id)}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>{actions(s)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {status === "CanLoadMore" && (
        <Button variant="outline" onClick={() => loadMore(24)}>
          Load more
        </Button>
      )}

      <ReviewDialog
        open={reviewing !== null}
        onOpenChange={(open) => !open && setReviewing(null)}
        statementId={reviewing?._id}
        title={reviewing ? `Review ${name(reviewing)}` : "Review"}
      />

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting ? name(deleting) : "this statement"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {deleting?.rowCount ?? 0} rows are deleted.
              {deleting?.driveFileId
                ? " The Drive file is marked “deleted by user”, so the next agent run imports it again."
                : " It has no Drive file, so it comes back only if you import it again."}{" "}
              Rules and categories stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deleting) return;
                const label = name(deleting);
                try {
                  const { rowsDeleted } = await remove({ id: deleting._id });
                  toast.success(`Deleted ${label} and its ${rowsDeleted} rows.`);
                } catch (error) {
                  toast.error(errorText(error, "Could not delete the statement."));
                }
                setDeleting(null);
              }}
            >
              Delete statement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
