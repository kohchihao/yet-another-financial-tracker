import { useState } from "react";

/**
 * `value`, or the last one that wasn't undefined. Keeps a query's result on screen while the next one
 * loads, and a dialog's text in place while it closes. Pass a value that keeps its identity between
 * renders, such as a query result or a machine's state. Null counts as a value: a query that answers null
 * because the session ended must not leave the old figures on screen.
 */
export function useLastDefined<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value);
  if (value !== undefined && value !== last) setLast(value);
  return value !== undefined ? value : last;
}
