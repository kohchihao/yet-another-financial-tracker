"use client";

import { KeyRound, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AddPasskeyDialog } from "./AddPasskeyDialog";
import { RemovePasskeyDialog } from "./RemovePasskeyDialog";
import { SignInAgainDialog } from "./SignInAgainDialog";
import { usePasskeysViewModel } from "./usePasskeysViewModel";

export function PasskeysSettings() {
  const vm = usePasskeysViewModel();
  const addButton = (
    <Button disabled={!vm.canAdd} onClick={() => void vm.openAdd()}>
      Add passkey
    </Button>
  );
  return (
    <div className="w-full max-w-3xl px-4 py-6">
      <Card>
        <CardHeader>
          <CardTitle>Passkeys</CardTitle>
          <CardDescription>
            Sign in with your fingerprint, face or screen lock. GitHub sign-in still works.
          </CardDescription>
          {vm.passkeys.length > 0 && <CardAction>{addButton}</CardAction>}
        </CardHeader>
        <CardContent className="space-y-3">
          {vm.addedMessage && (
            <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
              {vm.addedMessage}
            </p>
          )}
          {vm.pageError && (
            <p role="alert" className="text-sm text-destructive">
              {vm.pageError}
            </p>
          )}
          {vm.unsupportedMessage && <p className="text-sm text-muted-foreground">{vm.unsupportedMessage}</p>}
          {vm.loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : vm.passkeys.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center">
              <div className="flex size-10 items-center justify-center rounded-md bg-muted">
                <KeyRound className="size-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">No passkeys yet</p>
                <p className="text-sm text-muted-foreground">Add one on each device you sign in from.</p>
              </div>
              {addButton}
            </div>
          ) : (
            <ul className="divide-y rounded-md border">
              {vm.passkeys.map((passkey) => (
                <li key={passkey.passkeyId} className="flex items-center gap-3 px-3 py-2">
                  <KeyRound className="size-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{passkey.name}</p>
                    <p className="text-xs text-muted-foreground">{passkey.added}</p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${passkey.name}`}
                    onClick={passkey.openRemove}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AddPasskeyDialog {...vm.add} />
      <SignInAgainDialog {...vm.again} />
      <RemovePasskeyDialog {...vm.remove} />
    </div>
  );
}
