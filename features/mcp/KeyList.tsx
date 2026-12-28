import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiKeyView } from "./useApiKeysViewModel";

/** The user's keys, newest first. `keys` is undefined while loading; `revoking` is set while one is being revoked. */
export function KeyList({ keys, revoking }: { keys: ApiKeyView[] | undefined; revoking: boolean }) {
  if (keys === undefined) return <p className="text-xs text-muted-foreground">Loading…</p>;
  if (keys.length === 0) return <p className="text-xs text-muted-foreground">No keys yet.</p>;
  return (
    <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
      {keys.map((key) => (
        <li key={key.id} className="flex items-center gap-3 px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{key.name}</span>
              {key.isReadOnly && <Badge variant="outline">Read only</Badge>}
              {key.isRevoked && <Badge variant="secondary">Revoked</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">
              <code>{key.prefix}…</code> · created {key.created}
              {" · "}last used {key.lastUsed}
            </p>
          </div>
          {!key.isRevoked && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive"
              disabled={revoking}
              onClick={key.revoke}
            >
              Revoke
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
