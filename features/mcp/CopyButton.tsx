"use client";

import { Check, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCopy } from "./useCopy";

/** Copies `text` and shows a tick for a moment, or a cross when the browser refuses. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { status, copy } = useCopy(text);
  return (
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      aria-label={status === "failed" ? "Couldn't copy. Select the text instead." : label}
      onClick={() => void copy()}
    >
      {status === "copied" ? <Check /> : status === "failed" ? <X className="text-destructive" /> : <Copy />}
    </Button>
  );
}
