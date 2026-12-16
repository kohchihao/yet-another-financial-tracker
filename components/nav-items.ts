import { BarChart2, CreditCard, LineChart, type LucideIcon } from 'lucide-react';

type NavGroup = { label: string | null; items: { title: string; href: string; icon: LucideIcon }[] };

/** Sidebar and mobile sheet navigation; the top bar shows the current item's title. */
export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [{ title: 'CSPX Tracker', href: '/dashboard', icon: BarChart2 }] },
  { label: 'Statements', items: [{ title: 'Spending', href: '/dashboard/spending', icon: LineChart }] },
  { label: 'Settings', items: [{ title: 'Cards', href: '/dashboard/settings/cards', icon: CreditCard }] },
];

export function navTitle(pathname: string): string {
  return NAV_GROUPS.flatMap((group) => group.items).find((item) => item.href === pathname)?.title ?? 'CSPX Tracker';
}
