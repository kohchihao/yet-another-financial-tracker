import { expect, test } from "vitest";
import { createMask } from "./mask";

test("hides figures only in privacy mode, keeping the currency prefix", () => {
  const shown = createMask(false);
  expect([shown.usd("$1.00"), shown.sgd("S$1.00"), shown.plain("+1.00%")]).toEqual(["$1.00", "S$1.00", "+1.00%"]);
  const hidden = createMask(true);
  expect([hidden.usd("$1.00"), hidden.sgd("S$1.00"), hidden.plain("+1.00%")]).toEqual(["$****", "S$****", "****"]);
});
