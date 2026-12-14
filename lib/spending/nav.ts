/**
 * Routes and titles for the main shell. The sidebar and the header title
 * both read this list, so a new page needs one entry here.
 */
export const CSPX_ROUTE = { title: "CSPX Tracker", href: "/dashboard" } as const;

export const SPENDING_ROUTES = [
  { title: "Spending", href: "/dashboard/spending" },
  { title: "Transactions", href: "/dashboard/spending/transactions" },
  { title: "Import", href: "/dashboard/spending/import" },
] as const;

/** Title for the page header. Unknown paths fall back to the CSPX title. */
export function pageTitle(pathname: string): string {
  const path = pathname.replace(/\/+$/, "") || "/";
  const match = SPENDING_ROUTES.find((route) => route.href === path);
  return match?.title ?? CSPX_ROUTE.title;
}

/** True when the sidebar item for `href` is the current page. */
export function isActiveRoute(pathname: string, href: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === href;
}
