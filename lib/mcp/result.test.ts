import { ConvexError } from "convex/values";
import { describe, expect, test, vi } from "vitest";
import { errorResult, jsonResult } from "./result";

describe("MCP results", () => {
  test("structured Convex errors go out as JSON with their code", () => {
    const result = errorResult(new ConvexError({ code: "total_mismatch", message: "x", side: "debits", expectedCents: 100, gotCents: 90 }));
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: { code: "total_mismatch", message: "x", side: "debits", expectedCents: 100, gotCents: 90 },
    });
  });

  test("string Convex errors go out as text", () => {
    expect(errorResult(new ConvexError("Invalid API key")).content[0].text).toBe("Invalid API key");
  });

  test("other errors are hidden from the agent", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(errorResult(new Error("secret detail")).content[0].text).not.toContain("secret");
    spy.mockRestore();
  });

  test("json results carry text and structured content", () => {
    expect(jsonResult({ a: 1 })).toEqual({ content: [{ type: "text", text: '{\n  "a": 1\n}' }], structuredContent: { a: 1 } });
  });
});
