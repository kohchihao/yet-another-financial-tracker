import { AddExpenseSheet } from "@/components/spending/AddExpenseSheet";
import { SpendingDashboard } from "@/components/spending/dashboard/SpendingDashboard";
import { ReviewButton } from "@/components/spending/review/ReviewButton";
import { currentMonthSgt, parseMonthParam } from "@/lib/spending/month";

export default async function SpendingPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const latestMonth = currentMonthSgt();
  const month = parseMonthParam((await searchParams).month, latestMonth);
  return (
    <SpendingDashboard
      month={month}
      latestMonth={latestMonth}
      actions={<AddExpenseSheet />}
      reviewAction={<ReviewButton />}
    />
  );
}
