import { describe, expect, it } from "vitest";
import { isActiveRoute, pageTitle } from "./nav";

describe("pageTitle", () => {
  it("names each spending page", () => {
    expect(pageTitle("/dashboard/spending")).toBe("Spending");
    expect(pageTitle("/dashboard/spending/transactions")).toBe("Transactions");
    expect(pageTitle("/dashboard/spending/import/")).toBe("Import");
  });

  it("keeps the CSPX title for the CSPX page and unknown paths", () => {
    expect(pageTitle("/dashboard")).toBe("CSPX Tracker");
    expect(pageTitle("/dashboard/other")).toBe("CSPX Tracker");
  });
});

describe("isActiveRoute", () => {
  it("matches only the exact page", () => {
    expect(isActiveRoute("/dashboard", "/dashboard")).toBe(true);
    expect(isActiveRoute("/dashboard/spending", "/dashboard")).toBe(false);
    expect(isActiveRoute("/dashboard/spending/", "/dashboard/spending")).toBe(true);
    expect(
      isActiveRoute("/dashboard/spending/transactions", "/dashboard/spending"),
    ).toBe(false);
  });
});
