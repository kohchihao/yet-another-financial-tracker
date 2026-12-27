"use client";

import { Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useImportTrades } from "@/features/portfolio/hooks/useImportTrades";

export function ImportDialog() {
  const { fileRef, ...vm } = useImportTrades();
  return (
    <Dialog open={vm.open} onOpenChange={vm.setOpen}>
      <DialogTrigger className={buttonVariants({ variant: "outline", size: "sm" })}>
        <Upload className="h-4 w-4 mr-1" />
        Import CSV
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import Transactions</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 mt-2">
          <Button variant="link" size="sm" className="p-0 h-auto" onClick={vm.downloadTemplate}>
            Download template CSV
          </Button>

          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            disabled={vm.importing}
            onClick={vm.beforeChoosing}
            onChange={vm.readFile}
            className="block w-full text-sm text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-input file:text-sm file:bg-background file:cursor-pointer"
          />

          {vm.successMessage && (
            <p className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">{vm.successMessage}</p>
          )}

          {(vm.validCount > 0 || vm.errors.length > 0) && (
            <div className="space-y-2">
              {vm.validCount > 0 && vm.errors.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {vm.validCount} valid row{vm.validCount !== 1 ? "s" : ""} ready to import.
                </p>
              )}
              {vm.errors.length > 0 && (
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 space-y-1 max-h-48 overflow-y-auto">
                  <p className="text-xs font-medium text-destructive">
                    {vm.errors.length} error{vm.errors.length !== 1 ? "s" : ""} found:
                  </p>
                  {vm.errors.map((err, i) => (
                    <p key={i} className="text-xs text-destructive/80">
                      {err.row > 0 ? `Row ${err.row}: ` : ""}
                      {err.reason}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          <Button onClick={() => void vm.importFile()} disabled={!vm.canImport} className="w-full">
            {vm.importing ? "Importing..." : `Import ${vm.validCount} Transaction${vm.validCount !== 1 ? "s" : ""}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
