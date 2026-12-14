"use client";

import { useMutation } from "convex/react";
import { Ban, Check, CircleCheck, EllipsisVertical, NotebookPen, Trash2, Undo2 } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { merchantLabel } from "./CategoryCell";

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message.replace(/^.*ConvexError: /, "") : fallback;
}

/** Exclude, mark reviewed, accept the agent's category, notes, delete. */
export function RowActions({ row }: { row: Doc<"spendingTransactions"> }) {
  const [notesOpen, setNotesOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [notes, setNotes] = useState(row.notes ?? "");
  const setExcluded = useMutation(api.spending.transactions.setExcluded);
  const markReviewed = useMutation(api.spending.transactions.markReviewed);
  const acceptCategory = useMutation(api.spending.transactions.acceptCategory);
  const saveNotes = useMutation(api.spending.transactions.setNotes);
  const remove = useMutation(api.spending.transactions.remove);

  async function run(action: () => Promise<unknown>, fallback: string) {
    try {
      await action();
    } catch (error) {
      toast.error(errorText(error, fallback));
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label={`Actions for ${row.description}`} />}
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {row.needsReview && (
            <DropdownMenuItem onClick={() => run(() => markReviewed({ id: row._id }), "Could not mark it reviewed.")}>
              <CircleCheck /> Mark OK
            </DropdownMenuItem>
          )}
          {row.categorySource === "agent" && (
            <DropdownMenuItem onClick={() => run(() => acceptCategory({ id: row._id }), "Could not accept the category.")}>
              <Check /> Accept agent category
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => run(() => setExcluded({ id: row._id, excluded: !row.excluded }), "Could not change it.")}
          >
            {row.excluded ? <Undo2 /> : <Ban />}
            {row.excluded ? "Include in spending" : "Exclude from spending"}
          </DropdownMenuItem>
          {!row.excluded && row.categoryId && (
            <DropdownMenuItem
              onClick={() =>
                run(async () => {
                  const { otherRowsChanged } = await setExcluded({ id: row._id, excluded: true, alwaysForMerchant: true });
                  toast.success(`${merchantLabel(row.merchantKey)} is now always excluded (${otherRowsChanged} other rows).`);
                }, "Could not save the rule.")
              }
            >
              <Ban /> Always exclude {merchantLabel(row.merchantKey)}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => {
              setNotes(row.notes ?? "");
              setNotesOpen(true);
            }}
          >
            <NotebookPen /> {row.notes ? "Edit notes" : "Add notes"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Notes</DialogTitle>
            <DialogDescription className="truncate">{row.description}</DialogDescription>
          </DialogHeader>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            rows={4}
            className="w-full rounded-md border bg-transparent p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Notes"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNotesOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                run(async () => {
                  await saveNotes({ id: row._id, notes });
                  setNotesOpen(false);
                }, "Could not save the notes.")
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this row?</AlertDialogTitle>
            <AlertDialogDescription>
              {row.description} on {row.txnDate}. Use this for a true duplicate. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => run(() => remove({ id: row._id }), "Could not delete the row.")}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
