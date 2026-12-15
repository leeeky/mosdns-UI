import { rm } from "node:fs/promises";
import { build } from "esbuild";

await rm("dist-server", { recursive: true, force: true });

const common = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  sourcemap: false,
  minify: false,
  legalComments: "none",
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  define: {
    "process.env.NODE_ENV": '"production"',
  },
};

await Promise.all([
  build({
    ...common,
    entryPoints: ["server/index.ts"],
    outfile: "dist-server/index.js",
  }),
  build({
    ...common,
    entryPoints: ["server/cli/init-config.ts"],
    outfile: "dist-server/cli/init-config.js",
  }),
  build({
    ...common,
    entryPoints: ["server/cli/sync-assets.ts"],
    outfile: "dist-server/cli/sync-assets.js",
  }),
]);
