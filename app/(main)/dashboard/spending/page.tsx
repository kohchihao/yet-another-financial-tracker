import { Wallet } from "lucide-react";
import { EmptyPage } from "@/components/spending/EmptyPage";

export default function SpendingPage() {
  return (
    <EmptyPage
      icon={Wallet}
      title="Spending"
      description="Monthly spend, categories and recent transactions will show here."
    />
  );
}
