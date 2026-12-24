import { z } from "zod";

export const CATEGORIES = [
  "Dining",
  "Groceries",
  "Transport",
  "Shopping",
  "Subscriptions",
  "Travel",
  "Bills",
  "Health",
  "Fees",
  "Entertainment",
  "Insurance",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

// + = money out. Payments, refunds and cashback are money in (negative).
export const OUTGOING_KINDS = ["purchase", "fee", "interest"] as const;
export const INCOMING_KINDS = ["payment", "refund", "cashback"] as const;
export const ROW_KINDS = [...OUTGOING_KINDS, ...INCOMING_KINDS] as const;
export type RowKind = (typeof ROW_KINDS)[number];

export const isOutgoingKind = (kind: RowKind) => (OUTGOING_KINDS as readonly RowKind[]).includes(kind);
/** Fees and interest: money out that isn't a purchase. */
export const isFeeKind = (kind: RowKind) => isOutgoingKind(kind) && kind !== "purchase";

export const FLAGS = ["fx_fee", "new_merchant", "price_up", "possible_duplicate"] as const;
export type Flag = (typeof FLAGS)[number];

// A real calendar date, so date maths never rolls 2026-02-30 into March.
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((date) => {
    const parsed = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
  }, "not a date");

// Amounts stay strings here; validateStatement parses them to cents so a bad
// amount comes back as invalid_amount with its row, not as a schema error.
export const statementRowSchema = z.object({
  txnDate: isoDate,
  postDate: isoDate.optional(),
  description: z.string().trim().min(1),
  amount: z.string(),
  kind: z.enum(ROW_KINDS),
  foreign: z
    .object({
      currency: z.string().regex(/^[A-Z]{3}$/),
      amountMinor: z.number().int().positive(),
    })
    .optional(),
  category: z.enum(CATEGORIES),
});

export const statementSchema = z.object({
  card: z.object({
    issuer: z.string().trim().min(1),
    last4: z.string().regex(/^\d{4}$/),
  }),
  statementMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "expected YYYY-MM"),
  periodStart: isoDate,
  periodEnd: isoDate,
  printedTotal: z.string(),
  // Stored rows may lack a filename, so it stays optional in the type (and the
  // Convex validator); new PDF imports must send one.
  source: z
    .object({
      kind: z.enum(["pdf", "sheet"]),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      filename: z.string().trim().min(1).optional().describe("The file's name. Required for kind pdf."),
    })
    .refine((source) => source.kind !== "pdf" || source.filename !== undefined, {
      path: ["filename"],
      message: "required for a PDF",
    }),
  rows: z.array(statementRowSchema).min(1),
});

export type StatementRowInput = z.infer<typeof statementRowSchema>;
export type StatementInput = z.infer<typeof statementSchema>;
