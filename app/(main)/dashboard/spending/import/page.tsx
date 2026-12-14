import { ImportPage } from "@/components/spending/import/ImportPage";
import { parseImportTab } from "@/lib/spending/importTabs";
import { currentMonthSgt } from "@/lib/spending/month";

export default async function SpendingImportPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const tab = parseImportTab((await searchParams).tab);
  return <ImportPage tab={tab} latestMonth={currentMonthSgt()} />;
}
