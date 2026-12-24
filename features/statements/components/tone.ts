/** Text colours for figures that carry a meaning. */
export const TONE = {
  good: "text-emerald-600 dark:text-emerald-400",
  bad: "text-red-600 dark:text-red-400",
  warn: "text-amber-700 dark:text-amber-400",
  muted: "text-muted-foreground",
};
export type Tone = keyof typeof TONE;
