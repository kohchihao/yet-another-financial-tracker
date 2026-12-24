"use client";

import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePrivacy } from "./PrivacyContext";

/** The eye button: hides or shows figures on every page. */
export function PrivacyButton() {
  const { isPrivate, togglePrivacy } = usePrivacy();
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-6 w-6 text-muted-foreground"
      onClick={togglePrivacy}
      aria-label={isPrivate ? "Show values" : "Hide values"}
    >
      {isPrivate ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </Button>
  );
}
