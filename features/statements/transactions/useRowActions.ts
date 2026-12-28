import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { bulkCategoryMachine } from "@/features/statements/lib/bulkCategoryMachine";
import type { Category, Flag } from "@/features/statements/lib/schema";
import { useMachine } from "@/hooks/useMachine";
import { convexErrorMessage } from "@/lib/errors";
import { newRequestId } from "@/lib/machine";
import { plural } from "./transactionsView";

type RowId = Id<"spendRows">;
export type Notice = { kind: "done" | "error"; text: string };

const done = (text: string): Notice => ({ kind: "done", text });

/** Ticked rows, and every change a row or the ticked rows can get. Results and errors show as `notice`. `onStart` runs before each change. */
export function useRowActions(onStart: () => void) {
  const [bulk, sendBulk] = useMachine(bulkCategoryMachine);
  // eslint-disable-next-line no-restricted-syntax -- a checkbox in the category menu, not a step
  const [applyToMerchant, setApplyToMerchant] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const saveCategory = useMutation(api.statements.setCategory);
  const saveExcluded = useMutation(api.statements.setExcluded);
  const saveDismissedFlag = useMutation(api.statements.dismissFlag);

  /** Returns whether it worked. */
  async function run(action: () => Promise<Notice | null>) {
    onStart();
    try {
      setNotice(await action());
      return true;
    } catch (error) {
      setNotice({ kind: "error", text: convexErrorMessage(error) });
      return false;
    }
  }

  return {
    notice,
    dismissNotice: () => setNotice(null),

    /** Ticked rows. One that has since left the page can still be in here. */
    selected: bulk.status === "none" ? [] : bulk.ids,
    select: (ids: RowId[]) => void sendBulk({ type: "selected", ids }),
    toggleSelected: (id: RowId) => void sendBulk({ type: "toggled", id }),
    clearSelected: () => void sendBulk({ type: "cleared" }),

    applyToMerchant,
    setApplyToMerchant,
    chooseCategory: (row: { id: RowId; merchantKey: string }, category: Category) =>
      run(async () => {
        const { updated } = await saveCategory({ ids: [row.id], category, applyToMerchant });
        return applyToMerchant
          ? done(
              `${row.merchantKey} is now ${category}: ${plural(updated, "row")} changed, and agents will use it on future imports.`,
            )
          : null;
      }),
    setExcluded: (id: RowId, excluded: boolean) =>
      run(async () => {
        await saveExcluded({ id, excluded });
        return null;
      }),
    dismissFlag: (id: RowId, flag: Flag) =>
      run(async () => {
        await saveDismissedFlag({ id, flag });
        return null;
      }),

    bulkCategory: bulk.category,
    setBulkCategory: (category: Category | "") => void sendBulk({ type: "categoryPicked", category }),
    applyingBulk: bulk.status === "applying",
    canApplyBulk: bulk.status === "selecting" && bulk.category !== "",
    /** Sets the picked category for `ids`, the ticked rows that are on the page. */
    applyBulkCategory: async (ids: RowId[]) => {
      const { category } = bulk;
      const request = newRequestId();
      if (category === "" || !sendBulk({ type: "submitted", request })) return;
      const worked = await run(async () => {
        const { updated } = await saveCategory({ ids, category });
        return done(`${plural(ids.length, "row")} set to ${category} (${updated} changed).`);
      });
      sendBulk({ type: worked ? "applied" : "applyFailed", request });
    },
  };
}
