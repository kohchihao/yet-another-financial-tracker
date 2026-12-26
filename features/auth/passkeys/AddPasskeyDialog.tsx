import { LoaderCircle } from "lucide-react";
import { FormField } from "@/components/FormField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PasskeysView } from "./usePasskeysViewModel";

/** Asks for a name, then waits for the browser's own passkey prompt. */
export function AddPasskeyDialog(add: PasskeysView["add"]) {
  return (
    <Dialog open={add.open} onOpenChange={(open) => !open && add.close()}>
      <DialogContent showCloseButton={false}>
        {add.waiting ? (
          <>
            <DialogHeader>
              <DialogTitle>Confirm it&apos;s you</DialogTitle>
              <DialogDescription>
                Follow your browser&apos;s prompt to use your fingerprint, face or screen lock.
              </DialogDescription>
            </DialogHeader>
            <p role="status" className="flex items-center gap-2.5">
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
              {add.saving ? "Saving…" : "Waiting for your browser…"}
            </p>
            <DialogFooter>
              <Button variant="outline" disabled={add.saving} onClick={add.close}>
                Cancel
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={add.submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Add a passkey</DialogTitle>
              <DialogDescription>Name it after this device, so you can tell your passkeys apart.</DialogDescription>
            </DialogHeader>
            <FormField
              id="passkey-name"
              label="Name"
              value={add.name}
              onChange={(e) => add.setName(e.target.value)}
              maxLength={40}
              autoFocus
            >
              {add.error && (
                <p role="alert" className="text-sm text-destructive">
                  {add.error}
                </p>
              )}
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={add.close}>
                Cancel
              </Button>
              <Button type="submit" disabled={!add.canSubmit}>
                {add.submitLabel}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
