"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

export type KeyScope = "read" | "write";
export type ApiKeyView = NonNullable<ReturnType<typeof useApiKeysViewModel>["keys"]>[number];

const dateFormat = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (ms: number | null) => (ms === null ? "Never" : dateFormat.format(new Date(ms)));

export function useApiKeysViewModel() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<KeyScope>("write");
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const keys = useQuery(api.apiKeys.listApiKeys);
  const createApiKey = useAction(api.apiKeys.createApiKey);
  const revokeApiKey = useMutation(api.apiKeys.revokeApiKey);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const result = await createApiKey({ name: name.trim(), scope });
      setNewKey(result.key);
      setName("");
    } catch (err) {
      setError(errorMessage(err, "Could not create key"));
    } finally {
      setCreating(false);
    }
  }

  async function revoke(id: Id<"apiKeys">) {
    if (!window.confirm("Revoke this key? Clients using it will stop working.")) return;
    await revokeApiKey({ id });
  }

  return {
    open,
    /** Closing clears the form and the new key, which can't be shown again. */
    setOpen: (next: boolean) => {
      setOpen(next);
      if (!next) {
        setNewKey(null);
        setError(null);
        setName("");
        setScope("write");
      }
    },
    endpoint: typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`,
    newKey,
    name,
    setName,
    scope,
    setScope,
    creating,
    canCreate: !creating && name.trim() !== "",
    create,
    error,
    /** Undefined while loading. */
    keys: keys?.map((key) => ({
      id: key._id,
      name: key.name,
      prefix: key.prefix,
      isReadOnly: key.scope === "read",
      isRevoked: key.revokedAt !== null,
      created: formatDate(key.createdAt),
      lastUsed: formatDate(key.lastUsedAt),
      revoke: () => revoke(key._id),
    })),
  };
}
