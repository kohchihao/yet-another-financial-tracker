export interface Transaction {
  type: "BUY" | "SELL";
  date: string;
  units: number;
  priceUSD: number;
  createdAt: number;
}

export function computeTotalUnits(transactions: Transaction[]): number {
  return transactions.reduce((sum, t) => {
    return sum + (t.type === "BUY" ? t.units : -t.units);
  }, 0);
}
