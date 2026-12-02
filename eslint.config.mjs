import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated and vendored assets (not hand-written source):
    "public/app.js",
    "public/app.*.js",
    "public/{login,appearance}.js",
    "public/attachment-preview.mjs",
    "public/{canvas-geometry,canvas-shapes,research-projects}*.mjs",
    "public/{pdfjs,whiteboard}/**",
    "public/papergraph/pyodide/**",
    "lib/{ui,home-ui,login-ui}.ts",
    "lib/papergraph-contract.mjs",
    "vendor/**",
    "dist/**",
    ".wrangler/**",
    ".tmp/**",
    "licenses/**",
  ]),
]);

export default eslintConfig;
