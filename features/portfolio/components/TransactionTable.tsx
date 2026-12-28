import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Doc } from "@/convex/_generated/dataModel";
import { TransactionRow } from "./TransactionRow";

interface TransactionTableProps {
  status: "loading" | "empty" | "ready";
  transactions: Doc<"transactions">[];
}

export function TransactionTable({ status, transactions }: TransactionTableProps) {
  if (status === "loading") {
    return <div className="text-center py-12 text-sm text-muted-foreground">Loading…</div>;
  }
  if (status === "empty") {
    return (
      <div className="text-center py-12 text-sm text-muted-foreground">No transactions yet. Add your first trade.</div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow>
            <TableHead className="whitespace-nowrap">Date</TableHead>
            <TableHead className="text-right whitespace-nowrap">Units</TableHead>
            <TableHead className="text-right whitespace-nowrap">Price (USD)</TableHead>
            <TableHead className="hidden sm:table-cell text-right whitespace-nowrap">Invested Capital (USD)</TableHead>
            <TableHead className="hidden sm:table-cell text-right whitespace-nowrap">Tx Cost (USD)</TableHead>
            <TableHead className="text-right whitespace-nowrap">Total Output (USD)</TableHead>
            <TableHead className="text-center">Type</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {transactions.map((t) => (
            <TransactionRow key={t._id} trade={t} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
