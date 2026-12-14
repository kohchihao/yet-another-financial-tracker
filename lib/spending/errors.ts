import { ConvexError } from "convex/values";

/** A message for a toast: a ConvexError's own text, else the fallback. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "string") return data;
    if (data && typeof data === "object" && "message" in data && typeof data.message === "string") return data.message;
  }
  return fallback;
}
