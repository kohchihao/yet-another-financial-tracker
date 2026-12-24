import { ConvexError } from "convex/values";

/** The error's own message, or `fallback` when something other than an Error was thrown. */
export const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** What a ConvexError says; anything else is unexpected, so its details stay hidden. */
export const convexErrorMessage = (error: unknown) =>
  error instanceof ConvexError ? String(error.data) : "Something went wrong. Please try again.";
