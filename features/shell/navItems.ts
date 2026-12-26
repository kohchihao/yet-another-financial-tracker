import { BarChart2, CreditCard, KeyRound, LineChart, List, type LucideIcon } from "lucide-react";

type NavGroup = { label: string | null; items: { title: string; href: string; icon: LucideIcon }[] };

/** Sidebar and mobile sheet navigation; the top bar shows the current item's title. */
export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [{ title: "CSPX Tracker", href: "/dashboard", icon: BarChart2 }] },
  {
    label: "Statements",
    items: [
      { title: "Spending", href: "/dashboard/spending", icon: LineChart },
      { title: "Transactions", href: "/dashboard/transactions", icon: List },
    ],
  },
  {
    label: "Settings",
    items: [
      { title: "Cards", href: "/dashboard/settings/cards", icon: CreditCard },
      { title: "Passkeys", href: "/dashboard/settings/passkeys", icon: KeyRound },
    ],
  },
];

export function navTitle(pathname: string): string {
  return NAV_GROUPS.flatMap((group) => group.items).find((item) => item.href === pathname)?.title ?? "CSPX Tracker";
}
