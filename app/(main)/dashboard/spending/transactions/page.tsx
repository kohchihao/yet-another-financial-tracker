import { TransactionsPage } from "@/components/spending/transactions/TransactionsPage";
import { parseFilters } from "@/lib/spending/filters";

export default async function SpendingTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  return <TransactionsPage filters={parseFilters(await searchParams)} />;
}
