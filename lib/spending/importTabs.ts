/** Tabs of the Import page, also read by its server page from ?tab=. */
export const IMPORT_TABS = ["coverage", "statements", "files", "rules", "accounts"] as const;
export type ImportTab = (typeof IMPORT_TABS)[number];

export function parseImportTab(value: string | string[] | undefined): ImportTab {
  return typeof value === "string" && (IMPORT_TABS as readonly string[]).includes(value) ? (value as ImportTab) : "coverage";
}
