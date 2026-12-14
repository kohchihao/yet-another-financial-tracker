"use client";

import { useMutation, useQuery } from "convex/react";
import { Archive, ArchiveRestore, Banknote, CreditCard, Landmark, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { errorText } from "@/lib/spending/errors";
import { currentMonthSgt, monthLabel } from "@/lib/spending/month";
import { cn } from "@/lib/utils";

type Source = Doc<"fundingSources">;
type AddableKind = "bank_account" | "credit_card";

const KIND_LABEL: Record<Source["kind"], string> = { bank_account: "Bank account", credit_card: "Card", cash: "Cash" };
const KIND_ITEMS: { value: AddableKind; label: string }[] = [
  { value: "bank_account", label: "Bank account" },
  { value: "credit_card", label: "Credit card" },
];
const KIND_ICON = { bank_account: Landmark, credit_card: CreditCard, cash: Banknote } as const;

/**
 * The cards and bank accounts statements are imported into. Only the last
 * 4 digits are kept. Adding a bank account also adds its bill payment and
 * own-transfer rules (see the Rules tab).
 */
export function AccountsTab() {
  const sources = useQuery(api.spending.sources.list, { includeArchived: true });
  const [editing, setEditing] = useState<Source | "new" | null>(null);

  if (sources === undefined) return <Skeleton className="h-64 w-full rounded-xl" />;
  const active = sources.filter((s) => s.archivedAt === undefined);
  const archived = sources.filter((s) => s.archivedAt !== undefined);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Statements are matched to an account by its issuer and last 4 digits. Only the last 4 are stored.</p>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> Add account
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {active.map((source) => (
          <SourceCard key={source._id} source={source} onEdit={() => setEditing(source)} />
        ))}
      </div>
      {archived.length > 0 && (
        <section aria-label="Archived" className="space-y-3">
          <h3 className="text-sm font-medium text-muted-foreground">Archived · {archived.length}</h3>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {archived.map((source) => (
              <SourceCard key={source._id} source={source} onEdit={() => setEditing(source)} />
            ))}
          </div>
        </section>
      )}
      {editing && <SourceDialog source={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SourceCard({ source, onEdit }: { source: Source; onEdit: () => void }) {
  const archive = useMutation(api.spending.sources.archive);
  const unarchive = useMutation(api.spending.sources.unarchive);
  const Icon = KIND_ICON[source.kind];
  const isArchived = source.archivedAt !== undefined;
  const details = [
    source.issuer,
    source.last4 ? `•• ${source.last4}` : null,
    source.statementDay ? `statement on the ${ordinal(source.statementDay)}` : null,
    source.activeFromMonth ? `from ${monthLabel(source.activeFromMonth)}` : null,
  ].filter(Boolean);

  return (
    <Card size="sm" className={cn(isArchived && "opacity-70")}>
      <CardContent className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted" aria-hidden>
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium">{source.name}</span>
            <Badge variant="outline">{KIND_LABEL[source.kind]}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{details.join(" · ")}</p>
        </div>
        {source.kind !== "cash" && (
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${source.name}`} onClick={onEdit}>
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={isArchived ? `Restore ${source.name}` : `Archive ${source.name}`}
              onClick={async () => {
                try {
                  if (isArchived) await unarchive({ id: source._id });
                  else await archive({ id: source._id });
                  toast.success(isArchived ? `Restored ${source.name}.` : `Archived ${source.name}. Its statements and rows stay.`);
                } catch (error) {
                  toast.error(errorText(error, "Could not change the account."));
                }
              }}
            >
              {isArchived ? <ArchiveRestore /> : <Archive />}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SourceDialog({ source, onClose }: { source: Source | null; onClose: () => void }) {
  const create = useMutation(api.spending.sources.create);
  const update = useMutation(api.spending.sources.update);
  const [kind, setKind] = useState<AddableKind>(source?.kind === "credit_card" ? "credit_card" : "bank_account");
  const [name, setName] = useState(source?.name ?? "");
  const [issuer, setIssuer] = useState(source?.issuer ?? "");
  const [last4, setLast4] = useState(source?.last4 ?? "");
  const [statementDay, setStatementDay] = useState(source?.statementDay?.toString() ?? "");
  // New accounts start this month, so coverage does not count earlier months as missing.
  const [fromMonth, setFromMonth] = useState(source ? (source.activeFromMonth ?? "") : currentMonthSgt());
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const errors = {
    name: name.trim() === "" ? "Add a name." : null,
    issuer: issuer.trim() === "" ? "Add the bank or issuer." : null,
    last4: last4 !== "" && !/^\d{4}$/.test(last4) ? "Exactly 4 digits. Never the full number." : null,
    statementDay:
      statementDay !== "" && !(/^\d{1,2}$/.test(statementDay) && Number(statementDay) >= 1 && Number(statementDay) <= 31)
        ? "A day from 1 to 31."
        : null,
    fromMonth: fromMonth !== "" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(fromMonth) ? "Pick a month." : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const show = (field: keyof typeof errors) => (touched ? errors[field] : null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (invalid) return;
    setSaving(true);
    const fields = {
      name,
      issuer,
      last4: last4 === "" ? undefined : last4,
      statementDay: statementDay === "" ? undefined : Number(statementDay),
      activeFromMonth: fromMonth === "" ? undefined : fromMonth,
    };
    try {
      if (source) {
        await update({ id: source._id, ...fields });
        toast.success(`Saved ${name.trim()}.`);
      } else {
        await create({ kind, ...fields });
        toast.success(
          kind === "bank_account"
            ? `Added ${name.trim()}, with its bill payment and own-transfer rules.`
            : `Added ${name.trim()}.`,
        );
      }
      onClose();
    } catch (error) {
      toast.error(errorText(error, "Could not save the account."));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{source ? `Edit ${source.name}` : "Add account"}</DialogTitle>
          <DialogDescription>Only the last 4 digits of a card or account number are kept.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={save} noValidate>
          {!source && (
            <div className="space-y-1.5">
              <Label htmlFor="source-kind">Type</Label>
              <Select items={KIND_ITEMS} value={kind} onValueChange={(value) => value && setKind(value as AddableKind)}>
                <SelectTrigger id="source-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <Field id="source-name" label="Name" error={show("name")}>
            <Input
              id="source-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder={kind === "bank_account" ? "e.g. OCBC 360" : "e.g. Citi Rewards"}
              aria-invalid={show("name") ? true : undefined}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="source-issuer" label="Bank or issuer" error={show("issuer")}>
              <Input
                id="source-issuer"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                maxLength={60}
                placeholder="e.g. OCBC"
                aria-invalid={show("issuer") ? true : undefined}
              />
            </Field>
            <Field id="source-last4" label="Last 4 digits" error={show("last4")}>
              <Input
                id="source-last4"
                value={last4}
                onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                placeholder="1234"
                aria-invalid={show("last4") ? true : undefined}
              />
            </Field>
          </div>
          <Field id="source-from" label="First statement" error={show("fromMonth")}>
            <Input
              id="source-from"
              type="month"
              value={fromMonth}
              max={currentMonthSgt()}
              onChange={(e) => setFromMonth(e.target.value)}
              aria-describedby="source-from-hint"
              aria-invalid={show("fromMonth") ? true : undefined}
            />
            <p id="source-from-hint" className="text-xs text-muted-foreground">
              Coverage does not ask for statements before this month.
            </p>
          </Field>
          {(source?.kind ?? kind) === "credit_card" && (
            <Field id="source-day" label="Statement day (optional)" error={show("statementDay")}>
              <Input
                id="source-day"
                value={statementDay}
                onChange={(e) => setStatementDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
                inputMode="numeric"
                placeholder="e.g. 25"
                aria-invalid={show("statementDay") ? true : undefined}
              />
            </Field>
          )}
          {!source && kind === "bank_account" && (
            <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              Two rules are added for this account: <strong className="text-foreground">bill payment</strong> (paying a card) and{" "}
              <strong className="text-foreground">own account</strong> transfers are excluded, so they never count twice. Deposits are
              income and excluded too. Check the rule texts on the Rules tab against your first statement.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {source ? "Save" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error: string | null; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function ordinal(day: number): string {
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return `${day}${suffix}`;
}
