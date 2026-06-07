import { cpSync, mkdirSync } from "node:fs";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/cli.ts"],
  format: ["esm"],
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  dts: false,
  banner: {
    js: "#!/usr/bin/env node",
  },
  onSuccess: async () => {
    mkdirSync("dist/assets", { recursive: true });
    cpSync("src/assets", "dist/assets", { recursive: true });
  },
});
