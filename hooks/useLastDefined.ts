import { useState } from "react";

/**
 * `value`, or the last one that wasn't undefined. Keeps a query's result on screen while the next one
 * loads, and a dialog's text in place while it closes. Pass a value that keeps its identity between
 * renders, such as a query result or a machine's state.
 */
export function useLastDefined<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value);
  if (value !== undefined && value !== last) setLast(value);
  return value ?? last;
}
