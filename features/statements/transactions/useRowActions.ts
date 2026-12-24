import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category, Flag } from "@/features/statements/lib/schema";
import { convexErrorMessage } from "@/lib/errors";
import { plural } from "./transactionsView";

type RowId = Id<"spendRows">;

/** Ticked rows, and every change a row or the ticked rows can get. Results and errors show as `notice`. */
export function useRowActions() {
  const [selected, setSelected] = useState<RowId[]>([]);
  const [applyToMerchant, setApplyToMerchant] = useState(false);
  const [bulkCategory, setBulkCategory] = useState<Category | "">("");
  const [notice, setNotice] = useState<string | null>(null);
  const saveCategory = useMutation(api.statements.setCategory);
  const saveExcluded = useMutation(api.statements.setExcluded);
  const saveDismissedFlag = useMutation(api.statements.dismissFlag);

  async function run(action: () => Promise<string | null>) {
    try {
      setNotice(await action());
    } catch (error) {
      setNotice(convexErrorMessage(error));
    }
  }

  return {
    notice,
    dismissNotice: () => setNotice(null),

    selected,
    setSelected,
    toggleSelected: (id: RowId) =>
      setSelected((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])),

    applyToMerchant,
    setApplyToMerchant,
    chooseCategory: (row: { id: RowId; merchantKey: string }, category: Category) =>
      run(async () => {
        const { updated } = await saveCategory({ ids: [row.id], category, applyToMerchant });
        return applyToMerchant
          ? `${row.merchantKey} is now ${category}: ${plural(updated, "row")} changed, and agents will use it on future imports.`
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

    bulkCategory,
    setBulkCategory,
    applyBulkCategory: () =>
      run(async () => {
        if (!bulkCategory) return null;
        const { updated } = await saveCategory({ ids: selected, category: bulkCategory });
        setSelected([]);
        return `${plural(selected.length, "row")} set to ${bulkCategory} (${updated} changed).`;
      }),
  };
}
