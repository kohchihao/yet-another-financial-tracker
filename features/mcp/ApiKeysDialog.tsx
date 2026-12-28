"use client";

import { Bot } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CopyButton } from "./CopyButton";
import { KeyList } from "./KeyList";
import type { KeyScope } from "./lib/createKeyMachine";
import { useApiKeysViewModel } from "./useApiKeysViewModel";

/**
 * Manage personal API keys for the MCP endpoint (/api/mcp).
 * A new key is shown exactly once; afterwards only its prefix is visible.
 */
export function ApiKeysDialog() {
  const vm = useApiKeysViewModel();
  return (
    <Dialog open={vm.open} onOpenChange={vm.setOpen}>
      <DialogTrigger className={buttonVariants({ variant: "outline", size: "sm" })}>
        <Bot className="size-4" />
        AI access
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>AI access (MCP)</DialogTitle>
          <DialogDescription>
            Let AI tools add purchases, import statements and read your data. Connect them to the endpoint below with an
            API key as a bearer token. Read-only keys can&apos;t add purchases or import statements.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Endpoint</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-xs">{vm.endpoint}</code>
              <CopyButton text={vm.endpoint} label="Copy endpoint" />
            </div>
          </div>

          {vm.newKey ? (
            <div className="space-y-1.5 rounded-md border border-primary/40 p-3">
              <p className="text-xs font-medium">Copy your new key now — it won&apos;t be shown again.</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-md bg-muted px-2 py-1.5 text-xs">{vm.newKey}</code>
                <CopyButton text={vm.newKey} label="Copy API key" />
              </div>
              <p className="text-xs text-muted-foreground">
                Header: <code>Authorization: Bearer {"<key>"}</code>
              </p>
            </div>
          ) : (
            <form onSubmit={vm.create} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <Input
                className="basis-full sm:basis-auto"
                value={vm.name}
                onChange={(e) => vm.setName(e.target.value)}
                placeholder="Key name, e.g. Claude Code"
                maxLength={64}
                aria-label="Key name"
              />
              <select
                value={vm.scope}
                onChange={(e) => vm.setScope(e.target.value as KeyScope)}
                aria-label="Key access"
                className="h-8 rounded-md border bg-transparent px-2 text-sm"
              >
                <option value="write">Read and write</option>
                <option value="read">Read only</option>
              </select>
              <Button type="submit" size="sm" disabled={!vm.canCreate}>
                {vm.creating ? "Creating…" : "Create key"}
              </Button>
            </form>
          )}
          {vm.error && (
            <p role="alert" className="text-xs text-destructive">
              {vm.error}
            </p>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Your keys</p>
            <KeyList keys={vm.keys} revoking={vm.revoking} />
            {vm.revokeError && (
              <p role="alert" className="text-xs text-destructive">
                {vm.revokeError}
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
