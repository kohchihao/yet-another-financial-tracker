"use client";

import { usePathname } from "next/navigation";
import { pageTitle } from "@/lib/spending/nav";

/** Header title for the current page in the main shell. */
export function PageTitle() {
  const pathname = usePathname();
  return <span className="text-sm font-medium">{pageTitle(pathname)}</span>;
}
