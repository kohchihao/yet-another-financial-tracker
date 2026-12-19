'use client';

import { usePathname } from 'next/navigation';
import { navTitle } from '@/components/nav-items';

export function PageTitle() {
  return <span className="text-sm font-medium">{navTitle(usePathname())}</span>;
}
