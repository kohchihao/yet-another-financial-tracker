"use client";

import { ListChecks } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ReviewDialog } from "./ReviewDialog";

/** Opens the review list. Used by the dashboard's review card. */
export function ReviewButton({ disabled }: { disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        <ListChecks /> Review
      </Button>
      <ReviewDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
