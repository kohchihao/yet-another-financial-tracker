"use client";

import { useMutation } from "convex/react";
import { useRef } from "react";
import { api } from "@/convex/_generated/api";
import { importTradesMachine } from "@/features/portfolio/lib/importTradesMachine";
import { generateTemplate, parseCsv } from "@/features/portfolio/lib/tradesCsv";
import { useLastDefined } from "@/hooks/useLastDefined";
import { useMachine } from "@/hooks/useMachine";
import { downloadCsv } from "@/lib/downloadFile";
import { errorMessage } from "@/lib/errors";
import { newRequestId } from "@/lib/machine";

/** The Import CSV dialog: read a file, show its errors, then import when there are none. */
export function useImportTrades() {
  const [state, send] = useMachine(importTradesMachine);
  const fileRef = useRef<HTMLInputElement>(null);
  const importTransactions = useMutation(api.transactions.importTransactions);

  // While the dialog fades out it still shows its last content.
  const shown = useLastDefined(state.status === "closed" ? undefined : state);

  function clearFile() {
    if (fileRef.current) fileRef.current.value = "";
  }

  async function readFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const request = newRequestId();
    if (!send({ type: "fileChosen", request })) return;
    try {
      send({ type: "fileRead", request, result: parseCsv(await file.text()) });
    } catch {
      send({ type: "fileUnreadable", request });
    }
  }

  async function importFile() {
    if (state.status !== "ready" || !send({ type: "confirmed" })) return;
    try {
      const { inserted } = await importTransactions({ rows: state.rows });
      send({ type: "importSucceeded", count: inserted });
      clearFile();
    } catch (e) {
      send({ type: "importFailed", error: errorMessage(e, "Import failed") });
    }
  }

  return {
    open: state.status !== "closed",
    setOpen: (next: boolean) => void send({ type: next ? "opened" : "closed" }),
    fileRef,
    readFile,
    /** Browsers don't report choosing the same file again, which is what fixing its errors and retrying does. */
    beforeChoosing: () => {
      if (state.status === "invalid" || (state.status === "ready" && state.error !== null)) clearFile();
    },
    /** The rows that can be read, also from a file with errors. */
    validCount:
      shown?.status === "ready" || shown?.status === "importing"
        ? shown.rows.length
        : shown?.status === "invalid"
          ? shown.validCount
          : 0,
    errors:
      shown?.status === "invalid"
        ? shown.errors
        : shown?.status === "ready" && shown.error !== null
          ? [{ row: 0, reason: shown.error }]
          : [],
    successMessage: shown?.status === "imported" ? `${shown.count} transactions imported successfully.` : null,
    importing: shown?.status === "importing",
    canImport: state.status === "ready",
    importFile,
    downloadTemplate: () => downloadCsv("cspx-import-template.csv", generateTemplate()),
  };
}
