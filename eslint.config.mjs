import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Folder rules, explained in AGENTS.md.
const uiPackages = ["react", "react-dom", "convex/react", "next/navigation", "recharts", "lucide-react"].map(
  (name) => ({
    name,
    message: "lib/ and features/*/lib are plain functions with no React. Put this in a component or hook.",
  }),
);
const onlyLibMessage = "Only features/*/lib may be imported here, because Convex bundles it.";
const featuresOutsideLib = { regex: "features/(?![^/]+/lib/)", message: onlyLibMessage };
// The same rule for a relative path between features: "../../shell/navItems".
const siblingOutsideLib = { regex: "^\\.\\./\\.\\./(?!\\.\\./)[^/]+/(?!lib/)", message: onlyLibMessage };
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
    // open, saving, busy… as separate booleans is how a state machine starts out hidden.
    files: ["features/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='useState'][arguments.0.raw=/^(true|false)$/]",
          message:
            "Put open/saving/busy in a machine (AGENTS.md, State machines). For a plain on/off setting, disable this line and say so.",
        },
      ],
    },
  },
  {
    // *Page, dialog and card components only render.
    files: ["features/{portfolio,statements,mcp}/**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [{ name: "convex/react", message: "Put queries and mutations in a use*.ts hook." }] },
      ],
    },
  },
  {
    files: ["convex/**", "lib/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: uiPackages, patterns: [featuresOutsideLib, uiFolders] }],
    },
  },
  {
    files: ["features/*/lib/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: uiPackages, patterns: [featuresOutsideLib, siblingOutsideLib, uiFolders] },
      ],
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
