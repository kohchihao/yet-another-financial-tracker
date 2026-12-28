import type { Machine } from "../../../lib/machine";
import type { CsvRow, ParseError, ParseResult } from "./tradesCsv";

export type ImportTradesState =
  | { status: "closed" }
  | { status: "choosing" }
  | { status: "reading"; request: number }
  | { status: "invalid"; errors: ParseError[]; validCount: number }
  | { status: "ready"; rows: CsvRow[]; error: string | null }
  | { status: "importing"; rows: CsvRow[] }
  | { status: "imported"; count: number };
export type ImportTradesEvent =
  | { type: "opened" }
  | { type: "closed" }
  | { type: "fileChosen"; request: number }
  | { type: "fileRead"; request: number; result: ParseResult }
  | { type: "fileUnreadable"; request: number }
  | { type: "confirmed" }
  | { type: "importSucceeded"; count: number }
  | { type: "importFailed"; error: string };

const invalid = (errors: ParseError[], validCount = 0): ImportTradesState => ({
  status: "invalid",
  errors,
  validCount,
});

function checked({ valid, errors }: ParseResult): ImportTradesState {
  if (errors.length > 0) return invalid(errors, valid.length);
  if (valid.length === 0) return invalid([{ row: 0, reason: "File has no transactions" }]);
  return { status: "ready", rows: valid, error: null };
}

const close = (): ImportTradesState => ({ status: "closed" });
const read = (_: unknown, { request }: { request: number }): ImportTradesState => ({ status: "reading", request });

export const importTradesMachine: Machine<ImportTradesState, ImportTradesEvent> = {
  about: "The Import CSV dialog on the CSPX dashboard. All rows are imported, or none.",
  states: {
    closed: "No dialog.",
    choosing: "Waiting for a file.",
    reading: "Reading the file with this `request` id. A file chosen later takes over.",
    invalid: "The file has errors, so nothing can be imported from it.",
    ready: "Every row is good. `error` is why the last import failed; it can be tried again.",
    importing: "Sent. The dialog stays until the answer is in, and no other file can be chosen.",
    imported: "Done. Another file can be chosen.",
  },
  initial: { status: "closed" },
  on: {
    closed: { opened: () => ({ status: "choosing" }) },
    choosing: { fileChosen: read, closed: close },
    reading: {
      fileRead: (state, { request, result }) => (request === state.request ? checked(result) : null),
      fileUnreadable: (state, { request }) =>
        request === state.request ? invalid([{ row: 0, reason: "File couldn't be read" }]) : null,
      fileChosen: read,
      closed: close,
    },
    invalid: { fileChosen: read, closed: close },
    ready: { confirmed: ({ rows }) => ({ status: "importing", rows }), fileChosen: read, closed: close },
    importing: {
      importSucceeded: (_, { count }) => ({ status: "imported", count }),
      importFailed: ({ rows }, { error }) => ({ status: "ready", rows, error }),
    },
    imported: { fileChosen: read, closed: close },
  },
};
