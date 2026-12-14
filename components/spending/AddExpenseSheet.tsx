"use client";

import { useMutation } from "convex/react";
import { Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { isValidAmount, toCents } from "@/convex/lib/spending/money";
import type { PaymentMethod } from "@/convex/spending/validators";
import { useIsMobile } from "@/hooks/use-mobile";
import { errorText } from "@/lib/spending/errors";
import { sourceLabel } from "@/lib/spending/format";
import { todaySgt } from "@/lib/spending/month";
import { cn } from "@/lib/utils";
import { useSpendingLookups } from "./useSpendingLookups";

/** The Cash choice before a cash source exists: the server creates it on save. */
const NEW_CASH = "cash";
const NO_CATEGORY = "none";

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "paynow", label: "PayNow" },
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "giro", label: "GIRO" },
  { value: "transfer", label: "Transfer" },
  { value: "other", label: "Other" },
];

const DEFAULT_METHOD: Record<Doc<"fundingSources">["kind"], PaymentMethod> = {
  cash: "cash",
  bank_account: "paynow",
  credit_card: "card",
};

interface FormState {
  txnDate: string;
  description: string;
  amount: string;
  source: string;
  method: PaymentMethod;
  category: string;
  notes: string;
}

function emptyForm(cashId: string): FormState {
  return { txnDate: todaySgt(), description: "", amount: "", source: cashId, method: "cash", category: NO_CATEGORY, notes: "" };
}

/**
 * Add expense: cash, or a PayNow that should show now, before the bank
 * statement. Saved with no statement. Desktop: a side sheet. Phone: a drawer.
 */
export function AddExpenseSheet() {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  const trigger = (
    <Button onClick={() => setOpen(true)}>
      <Plus />
      Add expense
    </Button>
  );

  if (isMobile) {
    return (
      <>
        {trigger}
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent className="max-h-[92vh]">
            <DrawerHeader className="text-left">
              <DrawerTitle>Add expense</DrawerTitle>
              <DrawerDescription>{DESCRIPTION}</DrawerDescription>
            </DrawerHeader>
            {open && <ExpenseForm onDone={() => setOpen(false)} footer={DrawerFooter} scrollClassName="px-4" />}
          </DrawerContent>
        </Drawer>
      </>
    );
  }

  return (
    <>
      {trigger}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Add expense</SheetTitle>
            <SheetDescription>{DESCRIPTION}</SheetDescription>
          </SheetHeader>
          {open && <ExpenseForm onDone={() => setOpen(false)} footer={SheetFooter} scrollClassName="px-4" />}
        </SheetContent>
      </Sheet>
    </>
  );
}

const DESCRIPTION = "Cash, or a PayNow you want to see before the bank statement arrives.";

interface ExpenseFormProps {
  onDone: () => void;
  footer: React.ComponentType<React.ComponentProps<"div">>;
  scrollClassName?: string;
}

function ExpenseForm({ onDone, footer: Footer, scrollClassName }: ExpenseFormProps) {
  const id = useId();
  const lookups = useSpendingLookups();
  const add = useMutation(api.spending.expenses.add);

  const groups = useMemo(() => {
    const byKind = (kind: Doc<"fundingSources">["kind"]) => lookups.sources.filter((s) => s.kind === kind);
    const cash = byKind("cash")[0];
    return {
      cashId: cash?._id ?? NEW_CASH,
      banks: byKind("bank_account"),
      cards: byKind("credit_card"),
    };
  }, [lookups.sources]);

  const [form, setForm] = useState<FormState>(() => emptyForm(groups.cashId));
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A cash source that loads after the form opened replaces the "new cash" choice.
  const source = form.source === NEW_CASH ? groups.cashId : form.source;
  const selectedSource = lookups.sourceById.get(source);
  const isCash = source === NEW_CASH || selectedSource?.kind === "cash";

  const today = todaySgt();
  const amountOk = isValidAmount(form.amount) && toCents(form.amount) > 0;
  const problems = {
    txnDate: !form.txnDate ? "Pick a date." : form.txnDate > today ? "The date is in the future." : null,
    description: form.description.trim() === "" ? "Say what it was." : null,
    amount: amountOk ? null : "Use an amount above 0, e.g. 12.50.",
  };
  const valid = !problems.txnDate && !problems.description && !problems.amount;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const sourceItems = [
    { value: groups.cashId, label: "Cash" },
    ...groups.banks.map((s) => ({ value: s._id as string, label: sourceLabel(s) })),
    ...groups.cards.map((s) => ({ value: s._id as string, label: sourceLabel(s) })),
  ];
  const categoryItems = [
    { value: NO_CATEGORY, label: "No category" },
    ...lookups.categories.map((c) => ({ value: c._id as string, label: c.name })),
  ];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await add({
        txnDate: form.txnDate,
        description: form.description,
        amount: form.amount,
        sourceId: source === NEW_CASH ? undefined : (source as Id<"fundingSources">),
        method: form.method,
        categoryId: form.category === NO_CATEGORY ? undefined : (form.category as Id<"categories">),
        notes: form.notes.trim() || undefined,
      });
      const label = `“${form.description.trim()}”`;
      if (result.possibleDuplicate) {
        toast.warning(`Added ${label}. A row on the same account, date and amount exists, so both are in Review.`);
      } else {
        toast.success(`Added ${label}.`);
      }
      onDone();
    } catch (err) {
      setError(errorText(err, "Could not add the expense."));
    } finally {
      setSaving(false);
    }
  }

  const fieldError = (key: keyof typeof problems) =>
    touched && problems[key] ? (
      <p id={`${id}-${key}-error`} className="text-xs text-destructive">
        {problems[key]}
      </p>
    ) : null;

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <div className={cn("min-h-0 flex-1 space-y-4 overflow-y-auto py-2", scrollClassName)}>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-date`}>Date</Label>
            <Input
              id={`${id}-date`}
              type="date"
              max={today}
              value={form.txnDate}
              onChange={(e) => set("txnDate", e.target.value)}
              aria-invalid={touched && !!problems.txnDate}
              aria-describedby={problems.txnDate ? `${id}-txnDate-error` : undefined}
            />
            {fieldError("txnDate")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-amount`}>Amount (SGD)</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">S$</span>
              <Input
                id={`${id}-amount`}
                inputMode="decimal"
                placeholder="0.00"
                className="pl-8 tabular-nums"
                value={form.amount}
                onChange={(e) => set("amount", e.target.value)}
                aria-invalid={touched && !!problems.amount}
                aria-describedby={problems.amount ? `${id}-amount-error` : undefined}
              />
            </div>
            {fieldError("amount")}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-description`}>Description</Label>
          <Input
            id={`${id}-description`}
            placeholder="Hawker lunch, PayNow to Ali…"
            maxLength={200}
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            aria-invalid={touched && !!problems.description}
            aria-describedby={problems.description ? `${id}-description-error` : undefined}
          />
          {fieldError("description")}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={`${id}-source`}>Paid from</Label>
            <Select
              items={sourceItems}
              value={source}
              onValueChange={(value) => {
                if (!value) return;
                const next = lookups.sourceById.get(value as string);
                setForm((f) => ({ ...f, source: value as string, method: DEFAULT_METHOD[next?.kind ?? "cash"] }));
              }}
            >
              <SelectTrigger id={`${id}-source`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="w-auto max-w-[calc(100vw-2rem)] min-w-(--anchor-width)">
                <SelectGroup>
                  <SelectItem value={groups.cashId}>Cash</SelectItem>
                </SelectGroup>
                {groups.banks.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Bank accounts</SelectLabel>
                    {groups.banks.map((s) => (
                      <SelectItem key={s._id} value={s._id}>
                        {sourceLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {groups.cards.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Cards</SelectLabel>
                    {groups.cards.map((s) => (
                      <SelectItem key={s._id} value={s._id}>
                        {sourceLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={`${id}-method`}>Method</Label>
            <Select items={METHODS} value={form.method} onValueChange={(value) => value && set("method", value as PaymentMethod)}>
              <SelectTrigger id={`${id}-method`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-category`}>Category</Label>
          <Select items={categoryItems} value={form.category} onValueChange={(value) => value && set("category", value as string)}>
            <SelectTrigger id={`${id}-category`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {categoryItems.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {form.category === NO_CATEGORY && (
            <p className="text-xs text-muted-foreground">A matching rule sets it; otherwise it goes to Review.</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-notes`}>Notes</Label>
          <textarea
            id={`${id}-notes`}
            rows={2}
            maxLength={500}
            value={form.notes}
            onChange={(e) => set("notes", e.target.value)}
            className="flex w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            placeholder="Optional"
          />
        </div>

        {!isCash && (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            When the {selectedSource?.kind === "credit_card" ? "card" : "bank"} statement arrives, its row with the same
            date and amount is flagged as a possible duplicate, so you keep one of the two.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <Footer className="border-t bg-background">
        <Button type="submit" disabled={saving || (touched && !valid)}>
          {saving ? "Saving…" : "Save expense"}
        </Button>
      </Footer>
    </form>
  );
}
