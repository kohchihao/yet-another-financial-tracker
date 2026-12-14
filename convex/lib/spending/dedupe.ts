/**
 * The key that stops one statement row from being imported twice:
 * source | txn date | cents | merchant key | occurrence.
 * `occurrence` counts identical rows in the same statement (0, 1, ...), so
 * two real purchases of the same amount on one day both stay.
 */
export function dedupeKey(parts: {
  sourceId: string;
  txnDate: string;
  amountCents: number;
  merchantKey: string;
  occurrence: number;
}): string {
  return [parts.sourceId, parts.txnDate, parts.amountCents, parts.merchantKey, parts.occurrence].join("|");
}
