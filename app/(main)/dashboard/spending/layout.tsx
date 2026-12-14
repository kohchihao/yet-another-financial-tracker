import { Toaster } from "@/components/ui/sonner";

/** Shared by the spending pages: one toaster for row edits, reviews and imports. */
export default function SpendingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster />
    </>
  );
}
