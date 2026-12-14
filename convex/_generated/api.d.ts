/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as apiKeys from "../apiKeys.js";
import type * as auth from "../auth.js";
import type * as authErrors from "../authErrors.js";
import type * as lib_apiKeys from "../lib/apiKeys.js";
import type * as lib_spending_auth from "../lib/spending/auth.js";
import type * as lib_spending_bank from "../lib/spending/bank.js";
import type * as lib_spending_catalog from "../lib/spending/catalog.js";
import type * as lib_spending_dates from "../lib/spending/dates.js";
import type * as lib_spending_dedupe from "../lib/spending/dedupe.js";
import type * as lib_spending_filteredQuery from "../lib/spending/filteredQuery.js";
import type * as lib_spending_flags from "../lib/spending/flags.js";
import type * as lib_spending_importStatement from "../lib/spending/importStatement.js";
import type * as lib_spending_manualExpense from "../lib/spending/manualExpense.js";
import type * as lib_spending_merchant from "../lib/spending/merchant.js";
import type * as lib_spending_money from "../lib/spending/money.js";
import type * as lib_spending_review from "../lib/spending/review.js";
import type * as lib_spending_rules from "../lib/spending/rules.js";
import type * as lib_spending_sheetCsv from "../lib/spending/sheetCsv.js";
import type * as lib_spending_spend from "../lib/spending/spend.js";
import type * as lib_spending_totals from "../lib/spending/totals.js";
import type * as lib_transactions from "../lib/transactions.js";
import type * as mcp from "../mcp.js";
import type * as prices from "../prices.js";
import type * as spending_backfill from "../spending/backfill.js";
import type * as spending_categories from "../spending/categories.js";
import type * as spending_expenses from "../spending/expenses.js";
import type * as spending_imports from "../spending/imports.js";
import type * as spending_mcp from "../spending/mcp.js";
import type * as spending_review from "../spending/review.js";
import type * as spending_rules from "../spending/rules.js";
import type * as spending_sources from "../spending/sources.js";
import type * as spending_statements from "../spending/statements.js";
import type * as spending_summary from "../spending/summary.js";
import type * as spending_tables from "../spending/tables.js";
import type * as spending_transactions from "../spending/transactions.js";
import type * as spending_validators from "../spending/validators.js";
import type * as transactions from "../transactions.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  apiKeys: typeof apiKeys;
  auth: typeof auth;
  authErrors: typeof authErrors;
  "lib/apiKeys": typeof lib_apiKeys;
  "lib/spending/auth": typeof lib_spending_auth;
  "lib/spending/bank": typeof lib_spending_bank;
  "lib/spending/catalog": typeof lib_spending_catalog;
  "lib/spending/dates": typeof lib_spending_dates;
  "lib/spending/dedupe": typeof lib_spending_dedupe;
  "lib/spending/filteredQuery": typeof lib_spending_filteredQuery;
  "lib/spending/flags": typeof lib_spending_flags;
  "lib/spending/importStatement": typeof lib_spending_importStatement;
  "lib/spending/manualExpense": typeof lib_spending_manualExpense;
  "lib/spending/merchant": typeof lib_spending_merchant;
  "lib/spending/money": typeof lib_spending_money;
  "lib/spending/review": typeof lib_spending_review;
  "lib/spending/rules": typeof lib_spending_rules;
  "lib/spending/sheetCsv": typeof lib_spending_sheetCsv;
  "lib/spending/spend": typeof lib_spending_spend;
  "lib/spending/totals": typeof lib_spending_totals;
  "lib/transactions": typeof lib_transactions;
  mcp: typeof mcp;
  prices: typeof prices;
  "spending/backfill": typeof spending_backfill;
  "spending/categories": typeof spending_categories;
  "spending/expenses": typeof spending_expenses;
  "spending/imports": typeof spending_imports;
  "spending/mcp": typeof spending_mcp;
  "spending/review": typeof spending_review;
  "spending/rules": typeof spending_rules;
  "spending/sources": typeof spending_sources;
  "spending/statements": typeof spending_statements;
  "spending/summary": typeof spending_summary;
  "spending/tables": typeof spending_tables;
  "spending/transactions": typeof spending_transactions;
  "spending/validators": typeof spending_validators;
  transactions: typeof transactions;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authGithub: import("@convex-dev/auth/components/github/_generated/component.js").ComponentApi<"authGithub">;
};
