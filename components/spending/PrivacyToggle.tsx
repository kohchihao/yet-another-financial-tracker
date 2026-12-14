"use client";

import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePrivacy } from "@/context/PrivacyContext";

/** The same eye toggle as the CSPX page: hides every amount shown with <Money />. */
export function PrivacyToggle() {
  const { isPrivate, togglePrivacy } = usePrivacy();
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={togglePrivacy}
      aria-label={isPrivate ? "Show amounts" : "Hide amounts"}
      aria-pressed={isPrivate}
    >
      {isPrivate ? <EyeOff /> : <Eye />}
    </Button>
  );
}
