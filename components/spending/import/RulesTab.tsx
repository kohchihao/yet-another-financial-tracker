"use client";

import { useMutation, useQuery } from "convex/react";
import { Bot, Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useIsMobile } from "@/hooks/use-mobile";
import { errorText } from "@/lib/spending/errors";
import { sourceLabel } from "@/lib/spending/format";
import { CategoryChip } from "../CategoryChip";
import { useSpendingLookups, type SpendingLookups } from "../useSpendingLookups";

type Rule = Doc<"merchantRules">;
type Match = Rule["match"];

const MATCH_LABEL: Record<Match, string> = { exact: "is", prefix: "starts with", contains: "contains" };
const MATCH_ITEMS = (Object.keys(MATCH_LABEL) as Match[]).map((value) => ({ value, label: MATCH_LABEL[value] }));
const TYPE_LABEL: Record<string, string> = {
  bill_payment: "bill payment",
  own_transfer: "own transfer",
  income: "income",
  refund: "refund",
  fee: "fee",
  purchase: "purchase",
  interest: "interest",
  cashback: "cashback",
};

function sets(rule: Rule): string | null {
  const parts = [rule.setType ? `type ${TYPE_LABEL[rule.setType]}` : null, rule.setExcluded ? "excluded" : null].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** Agent suggestions first (Approve or Reject), then the active rules (edit, delete). */
export function RulesTab() {
  const rules = useQuery(api.spending.rules.list, {});
  const lookups = useSpendingLookups();
  const [editing, setEditing] = useState<Rule | null>(null);
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const remove = useMutation(api.spending.rules.remove);

  if (rules === undefined || !lookups.ready) return <Skeleton className="h-64 w-full rounded-xl" />;

  return (
    <div className="space-y-8">
      <section aria-label="Suggested by agents" className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <Bot className="size-4" aria-hidden /> Suggested by agents
          <span className="font-normal text-muted-foreground">· {rules.suggested.length}</span>
        </h3>
        {rules.suggested.length === 0 ? (
          <p className="rounded-xl border border-dashed py-6 text-center text-sm text-muted-foreground">
            No suggestions waiting. A suggested rule does nothing until you approve it.
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {rules.suggested.map((rule) => (
              <SuggestionCard key={rule._id} rule={rule} lookups={lookups} />
            ))}
          </div>
        )}
      </section>

      <section aria-label="Active rules" className="space-y-3">
        <h3 className="text-sm font-medium">
          Active rules <span className="font-normal text-muted-foreground">· {rules.active.length}</span>
        </h3>
        <p className="text-xs text-muted-foreground">
          Rules set the category when a statement is imported. The highest priority wins, then the longest pattern. Editing or deleting a rule
          does not change rows already imported.
        </p>
        <ActiveRules rules={rules.active} lookups={lookups} onEdit={setEditing} onDelete={setDeleting} />
      </section>

      {editing && <EditRuleDialog rule={editing} onClose={() => setEditing(null)} />}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the rule “{deleting?.pattern}”?</AlertDialogTitle>
            <AlertDialogDescription>Rows it already categorised keep their category. New imports of this merchant go to review.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deleting) return;
                try {
                  await remove({ id: deleting._id });
                  toast.success(`Deleted the rule “${deleting.pattern}”.`);
                } catch (error) {
                  toast.error(errorText(error, "Could not delete the rule."));
                }
                setDeleting(null);
              }}
            >
              Delete rule
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function RuleSentence({ rule, lookups }: { rule: Rule; lookups: SpendingLookups }) {
  const category = lookups.categoryById.get(rule.categoryId);
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      <span className="text-muted-foreground">Merchant {MATCH_LABEL[rule.match]}</span>
      <code className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">{rule.pattern}</code>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-muted-foreground" aria-hidden>
          →
        </span>
        <span className="sr-only">sets</span>
        <CategoryChip name={category?.name ?? "Unknown"} />
      </span>
    </span>
  );
}

function SuggestionCard({ rule, lookups }: { rule: Rule; lookups: SpendingLookups }) {
  const preview = useQuery(api.spending.rules.preview, { match: rule.match, pattern: rule.pattern, sourceId: rule.sourceId });
  const approve = useMutation(api.spending.rules.approve);
  const reject = useMutation(api.spending.rules.reject);
  const [busy, setBusy] = useState(false);
  const extra = sets(rule);
  const source = rule.sourceId ? sourceLabel(lookups.sourceById.get(rule.sourceId)) : null;

  async function run(action: () => Promise<string>, fallback: string) {
    setBusy(true);
    try {
      toast.success(await action());
    } catch (error) {
      toast.error(errorText(error, fallback));
      setBusy(false);
    }
  }

  return (
    <Card size="sm">
      <CardContent className="space-y-3">
        <RuleSentence rule={rule} lookups={lookups} />
        {(extra || source) && (
          <p className="text-xs text-muted-foreground">
            {[source ? `Only ${source}` : null, extra ? `Also sets ${extra}` : null].filter(Boolean).join(" · ")}
          </p>
        )}
        <blockquote className="border-l-2 pl-3 text-sm">{rule.reason ?? "No reason given."}</blockquote>
        <p className="text-xs text-muted-foreground">
          {rule.suggestedBy ? `Suggested by ${rule.suggestedBy}` : "Suggested by an agent"}
          {preview && ` · matches ${preview.matched} ${preview.matched === 1 ? "row" : "rows"}, ${preview.open} still open`}
        </p>
        {preview && preview.samples.length > 0 && (
          <p className="truncate text-xs text-muted-foreground" title={preview.samples.join(", ")}>
            e.g. {preview.samples.join(", ")}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { applied } = await approve({ id: rule._id });
                return `Approved “${rule.pattern}”. ${applied} open ${applied === 1 ? "row" : "rows"} updated.`;
              }, "Could not approve the rule.")
            }
          >
            <Check /> Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await reject({ id: rule._id });
                return `Rejected “${rule.pattern}”.`;
              }, "Could not reject the rule.")
            }
          >
            <X /> Reject
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ActiveRules({
  rules,
  lookups,
  onEdit,
  onDelete,
}: {
  rules: Rule[];
  lookups: SpendingLookups;
  onEdit: (rule: Rule) => void;
  onDelete: (rule: Rule) => void;
}) {
  const isMobile = useIsMobile();
  if (rules.length === 0) {
    return <p className="rounded-xl border border-dashed py-6 text-center text-sm text-muted-foreground">No rules yet.</p>;
  }
  const buttons = (rule: Rule) => (
    <div className="flex justify-end">
      <Button variant="ghost" size="icon-sm" aria-label={`Edit the rule ${rule.pattern}`} onClick={() => onEdit(rule)}>
        <Pencil />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete the rule ${rule.pattern}`} onClick={() => onDelete(rule)}>
        <Trash2 />
      </Button>
    </div>
  );
  const origin = (rule: Rule) =>
    rule.origin === "agent"
      ? "agent, approved"
      : rule.origin !== "seed"
        ? rule.origin
        : rule.sourceId !== undefined
          ? "account setup"
          : "from the sheet";

  if (isMobile) {
    return (
      <ul className="divide-y rounded-xl border">
        {rules.map((rule) => (
          <li key={rule._id} className="flex items-start gap-2 p-3">
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <RuleSentence rule={rule} lookups={lookups} />
              <p className="text-xs text-muted-foreground">
                {[sets(rule), `${rule.hits} hits`, origin(rule)].filter(Boolean).join(" · ")}
              </p>
            </div>
            {buttons(rule)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Match</TableHead>
            <TableHead>Pattern</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Card</TableHead>
            <TableHead>Also sets</TableHead>
            <TableHead className="text-right">Priority</TableHead>
            <TableHead className="text-right">Hits</TableHead>
            <TableHead>Origin</TableHead>
            <TableHead className="w-0" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rules.map((rule) => (
            <TableRow key={rule._id}>
              <TableCell className="text-muted-foreground">{MATCH_LABEL[rule.match]}</TableCell>
              <TableCell>
                <code className="text-xs font-medium">{rule.pattern}</code>
              </TableCell>
              <TableCell>
                <CategoryChip name={lookups.categoryById.get(rule.categoryId)?.name ?? "Unknown"} />
              </TableCell>
              <TableCell className="text-muted-foreground">{rule.sourceId ? sourceLabel(lookups.sourceById.get(rule.sourceId)) : "Any"}</TableCell>
              <TableCell className="text-muted-foreground">{sets(rule) ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{rule.priority}</TableCell>
              <TableCell className="text-right tabular-nums">{rule.hits}</TableCell>
              <TableCell className="text-muted-foreground">{origin(rule)}</TableCell>
              <TableCell>{buttons(rule)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function EditRuleDialog({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const [pattern, setPattern] = useState(rule.pattern);
  const [match, setMatch] = useState<Match>(rule.match);
  const [saving, setSaving] = useState(false);
  const preview = useQuery(api.spending.rules.preview, { match, pattern, sourceId: rule.sourceId });
  const update = useMutation(api.spending.rules.update);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit rule</DialogTitle>
          <DialogDescription>The pattern is compared with the merchant key, in capitals, on whole words.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            try {
              await update({ id: rule._id, pattern, match });
              toast.success("Rule saved.");
              onClose();
            } catch (error) {
              toast.error(errorText(error, "Could not save the rule."));
              setSaving(false);
            }
          }}
        >
          <div className="grid grid-cols-[8rem_1fr] gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="rule-match">Merchant</Label>
              <Select items={MATCH_ITEMS} value={match} onValueChange={(value) => value && setMatch(value as Match)}>
                <SelectTrigger id="rule-match" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MATCH_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-pattern">Pattern</Label>
              <Input id="rule-pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} maxLength={80} required />
            </div>
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {preview === undefined
              ? "Checking…"
              : `Matches ${preview.matched} ${preview.matched === 1 ? "row" : "rows"}${preview.samples.length > 0 ? `, e.g. ${preview.samples.slice(0, 3).join(", ")}` : ""}.`}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || pattern.trim().length < 2}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
