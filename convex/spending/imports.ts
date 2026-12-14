import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { importResult, importStatementInput, runStatementImport } from "../lib/spending/importStatement";

/**
 * Runs the statement import for a known user. Internal only: the MCP
 * mutation (part 9) resolves the user from the API key and calls
 * runStatementImport itself. Used by tests and by local scripts with
 * sample data:
 *
 *   npx convex run spending/imports:importStatement '{"userId":"…","input":{…}}'
 */
export const importStatement = internalMutation({
  args: { userId: v.id("users"), input: importStatementInput },
  returns: importResult,
  handler: (ctx, { userId, input }) => runStatementImport(ctx, { userId, origin: "manual", input }),
});
