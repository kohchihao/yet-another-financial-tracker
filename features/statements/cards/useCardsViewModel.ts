"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { addCardMachine, type CardForm } from "@/features/statements/lib/addCardMachine";
import { cardName } from "@/features/statements/lib/format";
import { renameCardMachine } from "@/features/statements/lib/renameCardMachine";
import { useMachine } from "@/hooks/useMachine";
import { convexErrorMessage } from "@/lib/errors";

export function useCardsViewModel() {
  const cards = useQuery(api.cards.listCards);
  const addCard = useMutation(api.cards.addCard);
  const renameCard = useMutation(api.cards.renameCard);
  const moveCard = useMutation(api.cards.moveCard);

  const [adding, sendAdd] = useMachine(addCardMachine);
  const [renaming, sendRename] = useMachine(renameCardMachine);
  // Moves aren't a machine: quick clicks on an arrow should all count, and Convex runs them in order.
  const [moveError, setMoveError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sendAdd({ type: "submitted" })) return;
    try {
      const result = await addCard(adding.form);
      sendAdd(result.ok ? { type: "added" } : { type: "addFailed", error: result.error });
    } catch (error) {
      sendAdd({ type: "addFailed", error: convexErrorMessage(error) });
    }
  }

  async function saveLabel() {
    if (renaming.status !== "editing" || !sendRename({ type: "submitted" })) return;
    try {
      const result = await renameCard({ id: renaming.id, label: renaming.label });
      sendRename(result.ok ? { type: "renamed" } : { type: "renameFailed", error: result.error });
    } catch (error) {
      sendRename({ type: "renameFailed", error: convexErrorMessage(error) });
    }
  }

  async function move(id: Id<"cards">, direction: "up" | "down") {
    setMoveError(null);
    try {
      await moveCard({ id, direction });
    } catch (error) {
      setMoveError(convexErrorMessage(error));
    }
  }

  return {
    loading: cards === undefined,
    cards: (cards ?? []).map((card, i, all) => ({
      ...card,
      description: cardName({ label: `${card.issuer} ${card.product}`, last4: card.last4 }),
      canMoveUp: i > 0,
      canMoveDown: i < all.length - 1,
      moveUp: () => move(card._id, "up"),
      moveDown: () => move(card._id, "down"),
      isEditing: renaming.status !== "viewing" && renaming.id === card._id,
      startEdit: () => void sendRename({ type: "started", id: card._id, label: card.label }),
    })),
    moveError,
    form: adding.form,
    setField: (field: keyof CardForm, value: string) => void sendAdd({ type: "changed", change: { [field]: value } }),
    formError: adding.status === "editing" ? adding.error : null,
    saving: adding.status === "saving",
    canSubmit: adding.status === "editing" && Object.values(adding.form).every((v) => v.trim() !== ""),
    submit,
    editLabel: renaming.status === "viewing" ? "" : renaming.label,
    setEditLabel: (label: string) => void sendRename({ type: "changed", label }),
    editError: renaming.status === "editing" ? renaming.error : null,
    savingLabel: renaming.status === "saving",
    saveLabel,
    cancelEdit: () => void sendRename({ type: "cancelled" }),
  };
}
