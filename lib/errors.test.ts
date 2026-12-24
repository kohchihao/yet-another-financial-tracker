import { ConvexError } from "convex/values";
import { expect, test } from "vitest";
import { convexErrorMessage, errorMessage } from "./errors";

test("errorMessage uses the fallback only for non-errors", () => {
  expect(errorMessage(new Error("No network"), "Failed")).toBe("No network");
  expect(errorMessage("oops", "Failed")).toBe("Failed");
});

test("convexErrorMessage hides unexpected errors", () => {
  expect(convexErrorMessage(new ConvexError("Card not found."))).toBe("Card not found.");
  expect(convexErrorMessage(new Error("stack details"))).toBe("Something went wrong. Please try again.");
});
