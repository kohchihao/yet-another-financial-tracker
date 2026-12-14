"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { Id } from "@/convex/_generated/dataModel";
import { useIsMobile } from "@/hooks/use-mobile";
import { ReviewList } from "./ReviewList";

interface ReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Only this statement's rows (the Statements tab's "Review"). */
  statementId?: Id<"statements">;
  title?: string;
}

const DESCRIPTION = "Set a category once and “Use for all” fixes that merchant’s other rows. Mark OK clears the flags.";

/** The review list. Desktop: a wide dialog. Phone: a near full-height drawer with a sticky Done. */
export function ReviewDialog({ open, onOpenChange, statementId, title = "Review" }: ReviewDialogProps) {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="h-[92vh] max-h-[92vh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>{DESCRIPTION}</DrawerDescription>
          </DrawerHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{open && <ReviewList statementId={statementId} />}</div>
          <DrawerFooter className="border-t bg-background">
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">{open && <ReviewList statementId={statementId} />}</div>
      </DialogContent>
    </Dialog>
  );
}
