import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    {
      // Convex bundles `import x from "*.wasm"` as a WebAssembly.Module
      // (password-hash-wasm, used by the auth password component). Do the same.
      name: "wasm-module",
      enforce: "pre",
      load(id) {
        if (!id.endsWith(".wasm")) return null;
        const base64 = readFileSync(id).toString("base64");
        return `export default new WebAssembly.Module(Uint8Array.from(atob("${base64}"), (c) => c.charCodeAt(0)));`;
      },
    },
  ],
  resolve: {
    alias: { "@": root },
  },
  test: {
    environment: "edge-runtime",
    // Other checkouts of this repo.
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
    server: {
      deps: {
        inline: ["convex-test", "password-hash-wasm"],
      },
    },
  },
});
