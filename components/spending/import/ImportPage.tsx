"use client";

import { useQuery } from "convex/react";
import { Check, Copy } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ApiKeysDialog } from "@/components/mcp/ApiKeysDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/convex/_generated/api";
import { sourceLabel } from "@/lib/spending/format";
import { IMPORT_TABS, type ImportTab } from "@/lib/spending/importTabs";
import { monthLabel } from "@/lib/spending/month";
import { PrivacyToggle } from "../PrivacyToggle";
import { useSpendingLookups } from "../useSpendingLookups";
import { AccountsTab } from "./AccountsTab";
import { CoverageGrid } from "./CoverageGrid";
import { FilesTab } from "./FilesTab";
import { RulesTab } from "./RulesTab";
import { importedAt, importedBy, StatementsTab } from "./StatementsTab";


interface ImportPageProps {
  tab: ImportTab;
  latestMonth: string;
}

/**
 * /dashboard/spending/import. Agents do the importing (over MCP); this page
 * shows what came in and what is missing, and holds the rules.
 */
export function ImportPage({ tab, latestMonth }: ImportPageProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [current, setCurrent] = useState<ImportTab>(tab);

  function selectTab(value: unknown) {
    if (typeof value !== "string" || !(IMPORT_TABS as readonly string[]).includes(value)) return;
    setCurrent(value as ImportTab);
    router.replace(value === "coverage" ? pathname : `${pathname}?tab=${value}`, { scroll: false });
  }

  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Import</h1>
        <PrivacyToggle />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <HowToImport />
        <LastImport />
      </div>

      <Tabs value={current} onValueChange={selectTab} className="gap-4">
        <TabsList className="w-full justify-start overflow-x-auto md:w-fit">
          <TabsTrigger value="coverage">Coverage</TabsTrigger>
          <TabsTrigger value="statements">Statements</TabsTrigger>
          <TabsTrigger value="files">Files</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
          <TabsTrigger value="accounts">Accounts</TabsTrigger>
        </TabsList>
        <TabsContent value="coverage">
          <CoverageGrid latestMonth={latestMonth} />
        </TabsContent>
        <TabsContent value="statements">
          <StatementsTab />
        </TabsContent>
        <TabsContent value="files">
          <FilesTab />
        </TabsContent>
        <TabsContent value="rules">
          <RulesTab />
        </TabsContent>
        <TabsContent value="accounts">
          <AccountsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function HowToImport() {
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const url = `${origin}/api/mcp`;
  const [copied, setCopied] = useState(false);

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>How to import</CardTitle>
        <CardDescription>
          An AI agent with Google Drive and this tracker&rsquo;s MCP reads the statement PDFs and imports them. The server checks every total, so
          nothing half-read is saved.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Create a key in AI access.</li>
          <li>Add the MCP server below to your agent, with the key as a Bearer token.</li>
          <li>
            Run the <code className="text-foreground">process_statements</code> prompt.
          </li>
        </ol>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/50 px-2 py-1.5 text-xs">{url}</code>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Copy the MCP URL"
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
          <ApiKeysDialog />
        </div>
      </CardContent>
    </Card>
  );
}

function LastImport() {
  const latest = useQuery(api.spending.statements.latest, {});
  const counts = useQuery(api.spending.review.countsByStatement, {});
  const lookups = useSpendingLookups();

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Last import</CardTitle>
        <CardDescription>The newest statement to arrive.</CardDescription>
      </CardHeader>
      <CardContent>
        {latest === undefined || !lookups.ready ? (
          <Skeleton className="h-12 w-full" />
        ) : latest === null ? (
          <p className="text-sm text-muted-foreground">Nothing imported yet.</p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Statement</dt>
            <dd className="font-medium">
              {sourceLabel(lookups.sourceById.get(latest.sourceId))} · {monthLabel(latest.statementMonth)}
            </dd>
            <dt className="text-muted-foreground">Imported</dt>
            <dd>
              {importedBy(latest)}, {importedAt(latest.importedAt)}
            </dd>
            <dt className="text-muted-foreground">Rows</dt>
            <dd>
              {latest.rowCount}
              {counts?.[latest._id] ? ` · ${counts[latest._id]} to review` : " · none to review"}
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
