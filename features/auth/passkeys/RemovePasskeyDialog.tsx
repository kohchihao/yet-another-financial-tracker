import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PasskeysView } from "./usePasskeysViewModel";

export function RemovePasskeyDialog(remove: PasskeysView["remove"]) {
  return (
    <AlertDialog open={remove.open} onOpenChange={(open) => !open && remove.close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {remove.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It stops working for sign-in straight away. You can still sign in with GitHub.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-sm text-muted-foreground">
          Your device keeps its own copy. Delete that in your password manager.
        </p>
        {remove.error && (
          <p role="alert" className="text-sm text-destructive">
            {remove.error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={remove.busy} onClick={() => void remove.confirm()}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
