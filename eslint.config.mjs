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
    "public/**", // output of scripts/sync-ui.mjs, incl. pdf.js and whiteboard bundles
    "vendor/**",
    "dist/**",
    ".wrangler/**",
    ".tmp/**",
    "licenses/**",
  ]),
]);

export default eslintConfig;
