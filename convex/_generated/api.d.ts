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
import type * as cards from "../cards.js";
import type * as http from "../http.js";
import type * as lib_apiKeys from "../lib/apiKeys.js";
import type * as lib_cards from "../lib/cards.js";
import type * as lib_passkeys from "../lib/passkeys.js";
import type * as lib_session from "../lib/session.js";
import type * as lib_statements_editing from "../lib/statements/editing.js";
import type * as lib_statements_flaggedRows from "../lib/statements/flaggedRows.js";
import type * as lib_statements_importing from "../lib/statements/importing.js";
import type * as lib_statements_transactionFilters from "../lib/statements/transactionFilters.js";
import type * as lib_statements_views from "../lib/statements/views.js";
import type * as lib_transactions from "../lib/transactions.js";
import type * as mcp from "../mcp.js";
import type * as passkeys from "../passkeys.js";
import type * as prices from "../prices.js";
import type * as statements from "../statements.js";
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
  cards: typeof cards;
  http: typeof http;
  "lib/apiKeys": typeof lib_apiKeys;
  "lib/cards": typeof lib_cards;
  "lib/passkeys": typeof lib_passkeys;
  "lib/session": typeof lib_session;
  "lib/statements/editing": typeof lib_statements_editing;
  "lib/statements/flaggedRows": typeof lib_statements_flaggedRows;
  "lib/statements/importing": typeof lib_statements_importing;
  "lib/statements/transactionFilters": typeof lib_statements_transactionFilters;
  "lib/statements/views": typeof lib_statements_views;
  "lib/transactions": typeof lib_transactions;
  mcp: typeof mcp;
  passkeys: typeof passkeys;
  prices: typeof prices;
  statements: typeof statements;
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
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  authGithub: import("@convex-dev/auth/components/github/_generated/component.js").ComponentApi<"authGithub">;
};
