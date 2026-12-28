"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { createKeyMachine, type KeyScope } from "@/features/mcp/lib/createKeyMachine";
import { useLastDefined } from "@/hooks/useLastDefined";
import { useMachine } from "@/hooks/useMachine";
import { useRequest } from "@/hooks/useRequest";
import { errorMessage } from "@/lib/errors";

export type ApiKeyView = NonNullable<ReturnType<typeof useApiKeysViewModel>["keys"]>[number];

const dateFormat = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (ms: number | null) => (ms === null ? "Never" : dateFormat.format(new Date(ms)));

export function useApiKeysViewModel() {
  const [state, send] = useMachine(createKeyMachine);
  const revocation = useRequest();

  const keys = useQuery(api.apiKeys.listApiKeys);
  const createApiKey = useAction(api.apiKeys.createApiKey);
  const revokeApiKey = useMutation(api.apiKeys.revokeApiKey);

  // While the dialog fades out it still shows the form. The new key isn't kept: closing forgets it.
  const form = useLastDefined(state.status === "naming" || state.status === "creating" ? state : undefined);
  const { name, scope } = form ?? { name: "", scope: "write" as const };

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!send({ type: "submitted" })) return;
    try {
      const { key } = await createApiKey({ name: name.trim(), scope });
      send({ type: "created", key });
    } catch (err) {
      send({ type: "createFailed", error: errorMessage(err, "Could not create key") });
    }
  }

  function revoke(id: Id<"apiKeys">) {
    if (!window.confirm("Revoke this key? Clients using it will stop working.")) return;
    void revocation.run(() => revokeApiKey({ id }));
  }

  return {
    open: state.status !== "closed",
    /** Closing clears the form and the new key, which can't be shown again. */
    setOpen: (next: boolean) => {
      if (send({ type: next ? "opened" : "closed" })) revocation.dismissError();
    },
    endpoint: typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`,
    newKey: state.status === "created" ? state.key : null,
    name,
    setName: (name: string) => void send({ type: "changed", change: { name } }),
    scope,
    setScope: (scope: KeyScope) => void send({ type: "changed", change: { scope } }),
    creating: state.status === "creating",
    canCreate: state.status === "naming" && name.trim() !== "",
    create,
    error: state.status === "naming" ? state.error : null,
    revoking: revocation.running,
    revokeError: revocation.error,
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
