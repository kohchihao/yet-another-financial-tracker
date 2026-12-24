'use client';

import { usePathname } from 'next/navigation';
import { navTitle } from './navItems';

export function PageTitle() {
  return <span className="text-sm font-medium">{navTitle(usePathname())}</span>;
}
