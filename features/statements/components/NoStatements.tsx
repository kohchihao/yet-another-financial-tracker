import Link from "next/link";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Shown by Spending and Transactions until the first import. */
export function NoStatements() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>No statements yet</CardTitle>
        <CardDescription>
          Statements are imported by AI agents over MCP (see AI access on the CSPX Tracker page). Add the cards they
          belong to in{" "}
          <Link href="/dashboard/settings/cards" className="underline underline-offset-2">
            Settings › Cards
          </Link>{" "}
          first.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
