import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ExportButton({ onExport, disabled }: { onExport: () => void; disabled: boolean }) {
  return (
    <Button variant="outline" size="sm" onClick={onExport} disabled={disabled}>
      <Download className="h-4 w-4 mr-1" />
      Export CSV
    </Button>
  );
}
