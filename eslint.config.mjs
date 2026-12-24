import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Folder rules, explained in AGENTS.md.
const uiPackages = ["react", "react-dom", "convex/react", "next/navigation", "recharts", "lucide-react"].map((name) => ({
  name,
  message: "lib/ and features/*/lib are plain functions with no React. Put this in a component or hook.",
}));
const featuresOutsideLib = {
  // "features/shell/x", or "../../shell/x" from inside features/*/lib.
  regex: "features/(?![^/]+/lib/)|^\\.\\./\\.\\./(?!\\.\\./|features/|lib/)[^/]+/(?!lib/)",
  message: "Only features/*/lib may be imported here, because Convex bundles it.",
};
const uiFolders = {
  regex: "^(@|\\.\\.?)/(.*/)?(components|hooks)/",
  message: "lib/, features/*/lib and convex/ can't use components or hooks.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // `const { secret, ...rest } = row` is how fields are dropped.
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }],
    },
  },
  {
    files: ["convex/**", "lib/**", "features/*/lib/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: uiPackages, patterns: [featuresOutsideLib, uiFolders] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Agent skills: CommonJS Node scripts, not app code.
    ".agents/**",
    // Other checkouts of this repo.
    ".claude/worktrees/**",
    // Written by `convex dev`.
    "convex/_generated/**",
  ]),
]);

export default eslintConfig;
