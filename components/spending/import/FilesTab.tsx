"use client";

import { useQuery } from "convex/react";
import { CircleSlash, FileWarning } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { importedAt } from "./StatementsTab";

/** Drive files an agent could not import (failed) or chose not to (skipped), with the reason. */
export function FilesTab() {
  const failed = useQuery(api.spending.statements.filesByStatus, { status: "failed" });
  const skipped = useQuery(api.spending.statements.filesByStatus, { status: "skipped" });
  if (failed === undefined || skipped === undefined) return <Skeleton className="h-40 w-full rounded-xl" />;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <FileList
        title="Failed"
        empty="No failed files."
        hint="The next agent run tries a failed file once more."
        files={failed}
        icon={<FileWarning className="size-4 text-red-600 dark:text-red-400" aria-hidden />}
      />
      <FileList
        title="Skipped"
        empty="No skipped files."
        hint="Usually a PDF that matches no card or account."
        files={skipped}
        icon={<CircleSlash className="size-4 text-muted-foreground" aria-hidden />}
      />
    </div>
  );
}

function FileList({ title, empty, hint, files, icon }: { title: string; empty: string; hint: string; files: Doc<"driveFiles">[]; icon: React.ReactNode }) {
  return (
    <section aria-label={`${title} files`} className="space-y-2">
      <h3 className="text-sm font-medium">
        {title} <span className="font-normal text-muted-foreground">· {files.length}</span>
      </h3>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {files.length === 0 ? (
        <p className="rounded-xl border border-dashed py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {files.map((file) => (
            <li key={file._id} className="flex gap-3 p-3">
              <span className="mt-0.5">{icon}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={file.fileName}>
                  {file.fileName}
                </p>
                <p className="text-sm">{file.reason ?? "No reason given"}</p>
                <p className="text-xs text-muted-foreground">
                  {importedAt(file.updatedAt)} · {file.attempts} {file.attempts === 1 ? "attempt" : "attempts"}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
