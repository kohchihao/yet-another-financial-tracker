"use client";

import { ArrowDown, ArrowUp, Pencil } from "lucide-react";
import { FormField } from "@/components/FormField";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CardForm } from "@/features/statements/lib/addCardMachine";
import { useCardsViewModel } from "./useCardsViewModel";

const FIELDS: { field: keyof CardForm; label: string; placeholder: string; inputMode?: "numeric" }[] = [
  { field: "issuer", label: "Issuer", placeholder: "UOB" },
  { field: "product", label: "Product", placeholder: "PPV" },
  { field: "last4", label: "Last 4 digits", placeholder: "4821", inputMode: "numeric" },
  { field: "label", label: "Label", placeholder: "UOB PPV" },
];

export function CardsSettings() {
  const vm = useCardsViewModel();
  return (
    <div className="w-full max-w-3xl space-y-6 px-4 py-6">
      <Card>
        <CardHeader>
          <CardTitle>Add a card</CardTitle>
          <CardDescription>
            Statements can only be imported for cards listed here. Agents match them by issuer and last 4 digits.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={vm.submit} className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map(({ field, label, placeholder, inputMode }) => (
              <FormField
                key={field}
                id={`card-${field}`}
                label={label}
                value={vm.form[field]}
                onChange={(e) => vm.setField(field, e.target.value)}
                placeholder={placeholder}
                inputMode={inputMode}
                maxLength={field === "last4" ? 4 : 40}
              />
            ))}
            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" disabled={!vm.canSubmit}>
                {vm.saving ? "Adding…" : "Add card"}
              </Button>
              {vm.formError && (
                <p role="alert" className="text-sm text-destructive">
                  {vm.formError}
                </p>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your cards</CardTitle>
          <CardDescription>Shown in this order on the Spending page. Cards can&apos;t be deleted.</CardDescription>
        </CardHeader>
        <CardContent>
          {vm.loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : vm.cards.length === 0 ? (
            <p className="text-sm text-muted-foreground">No cards yet.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {vm.cards.map((card) => (
                <li key={card._id} className="flex items-center gap-2 px-3 py-2">
                  {card.isEditing ? (
                    <form
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void vm.saveLabel();
                      }}
                    >
                      <Input
                        aria-label="Card label"
                        value={vm.editLabel}
                        onChange={(e) => vm.setEditLabel(e.target.value)}
                        maxLength={40}
                        className="min-w-0 flex-1"
                        autoFocus
                      />
                      <Button type="submit" size="sm" disabled={vm.savingLabel}>
                        {vm.savingLabel ? "Saving…" : "Save"}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={vm.savingLabel} onClick={vm.cancelEdit}>
                        Cancel
                      </Button>
                      {vm.editError && (
                        <p role="alert" className="w-full text-xs text-destructive">
                          {vm.editError}
                        </p>
                      )}
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{card.label}</p>
                        <p className="text-xs text-muted-foreground">{card.description}</p>
                      </div>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Rename ${card.label}`}
                        onClick={card.startEdit}
                      >
                        <Pencil />
                      </Button>
                    </>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Move ${card.label} up`}
                    disabled={!card.canMoveUp}
                    onClick={() => void card.moveUp()}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Move ${card.label} down`}
                    disabled={!card.canMoveDown}
                    onClick={() => void card.moveDown()}
                  >
                    <ArrowDown />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {vm.moveError && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {vm.moveError}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
