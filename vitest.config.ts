import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // Components are compiled with the automatic JSX runtime, as in Next.js
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
});
