"use client";

import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { generateTemplate, parseCsv, type ParseResult } from "@/features/portfolio/lib/tradesCsv";
import { downloadCsv } from "@/lib/downloadFile";
import { errorMessage } from "@/lib/errors";

const NOTHING_PARSED: ParseResult = { valid: [], errors: [] };

/** The Import CSV dialog: read a file, show its errors, then import when there are none. */
export function useImportTrades() {
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState(NOTHING_PARSED);
  const [importing, setImporting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importTransactions = useMutation(api.transactions.importTransactions);

  function clearFile() {
    setParsed(NOTHING_PARSED);
    if (fileRef.current) fileRef.current.value = "";
  }

  return {
    open,
    setOpen: (next: boolean) => {
      setOpen(next);
      if (!next) {
        clearFile();
        setSuccessMessage(null);
      }
    },
    fileRef,
    readFile: (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setSuccessMessage(null);
      const reader = new FileReader();
      reader.onload = (ev) => setParsed(parseCsv(ev.target?.result as string));
      reader.readAsText(file);
    },
    validCount: parsed.valid.length,
    errors: parsed.errors,
    successMessage,
    importing,
    canImport: parsed.valid.length > 0 && parsed.errors.length === 0 && !importing,
    importFile: async () => {
      if (parsed.valid.length === 0) return;
      setImporting(true);
      try {
        const { inserted } = await importTransactions({ rows: parsed.valid });
        setSuccessMessage(`${inserted} transactions imported successfully.`);
        clearFile();
      } catch (e) {
        const errors = [{ row: 0, reason: errorMessage(e, "Import failed") }];
        setParsed((current) => ({ ...current, errors }));
      } finally {
        setImporting(false);
      }
    },
    downloadTemplate: () => downloadCsv("cspx-import-template.csv", generateTemplate()),
  };
}
