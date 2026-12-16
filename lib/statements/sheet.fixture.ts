// Made-up sheet export for tests: invented merchants, cards and amounts.
const HEADER =
  "Statement Month,Card,Card last 4,Txn Date,Post Date,Description,Category,Foreign Currency,Foreign Amount,Amount SGD,Type";

export const FIXTURE = [
  HEADER,
  // BankA Gold ··1111, 2026-03: every row in the month before, earliest 62 days before month end.
  "2026-03,BankA Gold,1111,2026-01-28,,PIXEL BAKERY,Dining,,,12.30,Purchase",
  '2026-03,BankA Gold,1111,2026-02-03,2026-02-04,"LANTERN BOOKS, TOA PAYOH",Shopping,,,"1,204.50",Purchase',
  "2026-03,BankA Gold,1111,2026-02-10,,MOONBEAM STREAMING,Online/Subscriptions,USD,9.99,13.45,Purchase",
  "2026-03,BankA Gold,1111,2026-02-14,,ORBIT TELCO,Utilities/Telco,,,45.00,Purchase",
  "2026-03,BankA Gold,1111,2026-02-15,,SHIELD ASSURANCE,Insurance,,,88.10,Purchase",
  "2026-03,BankA Gold,1111,2026-02-20,,PAYMENT RECEIVED,Payment/Credit,,,-500.00,Payment",
  "2026-03,BankA Gold,1111,2026-02-21,,LATE FEE,Fees,,,25.00,Fee",
  "2026-03,BankA Gold,1111,2026-02-22,,LATE FEE REVERSAL,Fees,,,-25.00,Fee",
  "2026-03,BankA Gold,1111,2026-02-23,,TEAPOT TOYS,Shopping,,,-8.00,Refund",
  "2026-03,BankA Gold,1111,2026-02-24,,ZERO CHARGE TEST,Other,,,0.00,Purchase",
  "2026-03,BankA Gold,1111,2026-02-25,,PET CORNER,Pets,,,19.90,Purchase",
  // BankB Max Miles ··2222, 2026-03: one row in the month before, one inside.
  "2026-03,BankB Max Miles,2222,2026-02-18,,COMET RIDES,Transport,,,7.40,Purchase",
  "2026-03,BankB Max Miles,2222,2026-03-09,,HARBOUR MART,Groceries,,,64.20,Purchase",
  // BankB ··2222, 2026-04, plus one row with an impossible date (skipped).
  "2026-04,BankB Max Miles,2222,2026-04-02,,HARBOUR MART,Groceries,,,30.00,Purchase",
  "2026-04,BankB Max Miles,2222,2026-02-30,,BAD DATE ROW,Groceries,,,1.00,Purchase",
  // BankC Classic ··3333, 2026-05: spans more than 52 days, cannot pass the period check.
  "2026-05,BankC Classic,3333,2026-03-01,,FAR PAST CAFE,Dining,,,5.00,Purchase",
  "2026-05,BankC Classic,3333,2026-05-20,,NEAR CAFE,Dining,,,6.00,Purchase",
].join("\r\n");
