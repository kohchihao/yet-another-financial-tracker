'use client';

import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useState } from 'react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';

const EMPTY_FORM = { issuer: '', product: '', last4: '', label: '' };
export type CardForm = typeof EMPTY_FORM;

const message = (error: unknown) =>
  error instanceof ConvexError ? String(error.data) : 'Something went wrong. Please try again.';

export function useCardsViewModel() {
  const cards = useQuery(api.cards.listCards);
  const addCard = useMutation(api.cards.addCard);
  const renameCard = useMutation(api.cards.renameCard);
  const moveCard = useMutation(api.cards.moveCard);

  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: Id<'cards'>; label: string } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const result = await addCard(form);
      if (result.ok) setForm(EMPTY_FORM);
      else setFormError(result.error);
    } catch (error) {
      setFormError(message(error));
    } finally {
      setSaving(false);
    }
  }

  async function saveLabel() {
    if (!editing) return;
    try {
      const result = await renameCard(editing);
      if (!result.ok) return setEditError(result.error);
      setEditing(null);
      setEditError(null);
    } catch (error) {
      setEditError(message(error));
    }
  }

  return {
    loading: cards === undefined,
    cards: (cards ?? []).map((card, i, all) => ({
      ...card,
      description: `${card.issuer} ${card.product} ··${card.last4}`,
      canMoveUp: i > 0,
      canMoveDown: i < all.length - 1,
      moveUp: () => moveCard({ id: card._id, direction: 'up' }),
      moveDown: () => moveCard({ id: card._id, direction: 'down' }),
      isEditing: editing?.id === card._id,
      startEdit: () => {
        setEditing({ id: card._id, label: card.label });
        setEditError(null);
      },
    })),
    form,
    setField: (field: keyof CardForm, value: string) => setForm((f) => ({ ...f, [field]: value })),
    formError,
    saving,
    canSubmit: !saving && Object.values(form).every((v) => v.trim() !== ''),
    submit,
    editLabel: editing?.label ?? '',
    setEditLabel: (label: string) => setEditing((e) => (e ? { ...e, label } : e)),
    editError,
    saveLabel,
    cancelEdit: () => {
      setEditing(null);
      setEditError(null);
    },
  };
}
