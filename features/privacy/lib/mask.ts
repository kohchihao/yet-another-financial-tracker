/**
 * Hides figures while privacy mode is on. Pass text that is already formatted;
 * pick the function that matches its unit so the hidden text keeps the prefix.
 */
export function createMask(isPrivate: boolean) {
  const hideAs = (hidden: string) => (text: string) => (isPrivate ? hidden : text);
  return {
    usd: hideAs("$****"),
    sgd: hideAs("S$****"),
    /** Units and percentages. */
    plain: hideAs("****"),
  };
}
