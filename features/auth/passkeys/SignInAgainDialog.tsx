import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SignInButton } from "@/features/auth/SignInButton";
import { PasskeySignInButton } from "./PasskeySignInButton";
import type { PasskeysView } from "./usePasskeysViewModel";

export function SignInAgainDialog({ open, close, onSignedIn }: PasskeysView["again"]) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Sign in again to continue</DialogTitle>
          <DialogDescription>
            You signed in more than 10 minutes ago. Sign in again to add or remove a passkey.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <PasskeySignInButton onSignedIn={onSignedIn} />
          <SignInButton />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
