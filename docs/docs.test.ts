import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (doc: string) => readFileSync(doc, "utf8");

/** `code spans` that name a file, or a folder with a trailing slash. Import names such as `convex/react` don't count. */
const pathsIn = (text: string) =>
  [...text.matchAll(/`((?:\.agents|app|components|convex|docs|features|hooks|lib|scripts)\/[^`*\s]*)`/g)]
    .map((m) => m[1])
    .filter((path) => /(\/|\.\w+)$/.test(path));

const listed = (dir: string, wanted: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => wanted.test(file) && !file.startsWith("_generated") && !file.endsWith(".test.ts"))
    .map((file) => `${dir}/${file}`);

test.each(["AGENTS.md", "README.md", "docs/FEATURE_MAP.md"])("every path named in %s exists", (doc) => {
  expect(pathsIn(read(doc)).filter((path) => !existsSync(path))).toEqual([]);
});

test("the feature map names every feature, page, hook and Convex module", () => {
  const map = read("docs/FEATURE_MAP.md");
  const files = [
    ...listed("features", /(^|\/)(\w+Page\.tsx|use\w+\.ts)$/),
    ...listed("convex", /\.ts$/).filter((file) => file !== "convex/schema.ts"),
  ];
  expect(files.length).toBeGreaterThan(30);
  expect(readdirSync("features").filter((feature) => !map.includes(`\`features/${feature}/`))).toEqual([]);
  expect(files.filter((file) => !map.includes(`\`${file}\``))).toEqual([]);
});
