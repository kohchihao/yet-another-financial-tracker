import { Inbox } from "lucide-react";
import { EmptyPage } from "@/components/spending/EmptyPage";

export default function SpendingImportPage() {
  return (
    <EmptyPage
      icon={Inbox}
      title="Import"
      description="Statement coverage, imported statements, files and rules will show here."
    />
  );
}
