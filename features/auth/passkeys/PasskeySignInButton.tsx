"use client";

import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePasskeySignIn } from "./usePasskeySignIn";

export function PasskeySignInButton({ onSignedIn }: { onSignedIn?: () => void }) {
  const vm = usePasskeySignIn(onSignedIn);
  if (vm.hidden) return null;
  return (
    <div className="grid gap-3">
      <Button className="w-full" disabled={vm.disabled} onClick={() => void vm.start()}>
        <KeyRound />
        {vm.label}
      </Button>
      {vm.error && (
        <p role="alert" className="text-sm text-destructive">
          {vm.error}
        </p>
      )}
    </div>
  );
}
