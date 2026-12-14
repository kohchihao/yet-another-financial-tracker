import { ListOrdered } from "lucide-react";
import { EmptyPage } from "@/components/spending/EmptyPage";

export default function SpendingTransactionsPage() {
  return (
    <EmptyPage
      icon={ListOrdered}
      title="Transactions"
      description="All card and bank transactions, with filters and categories, will show here."
    />
  );
}
