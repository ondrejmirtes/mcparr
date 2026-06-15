import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  // Bundle our own code but keep node_modules external (installed in the image).
  skipNodeModulesBundle: true,
  banner: { js: "#!/usr/bin/env node" },
});
