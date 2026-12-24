'use client';

import { Button } from '@/components/ui/button';
import { api } from '@/convex/_generated/api';
import { exportToCsv } from '@/features/portfolio/lib/tradesCsv';
import { downloadCsv } from '@/lib/downloadFile';
import { useQuery } from 'convex/react';
import { Download } from 'lucide-react';

export function ExportButton() {
  const transactions = useQuery(api.transactions.listTransactions);

  function handleExport() {
    if (!transactions || transactions.length === 0) return;

    const today = new Date().toISOString().split('T')[0];
    downloadCsv(`cspx-transactions-${today}.csv`, exportToCsv(transactions));
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleExport}
      disabled={!transactions || transactions.length === 0}
    >
      <Download className="h-4 w-4 mr-1" />
      Export CSV
    </Button>
  );
}
