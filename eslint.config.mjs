import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  { settings: { next: { rootDir: "apps/web" } } },
  { rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }] } },
  {
    // ADR 0002: the domain package is pure TypeScript, no framework imports.
    files: ["packages/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["next", "next/*", "react", "react/*", "react-dom", "react-dom/*"] },
            { group: ["@/*", "@mikogym/web", "@mikogym/web/*"] },
            { group: ["postgres", "server-only"] },
          ],
        },
      ],
    },
  },
  {
    // CU-005a R-06: the domain stays deterministic. Time and randomness are inputs, never read inside.
    files: ["packages/domain/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Pass randomness in as a seeded input." },
        { object: "Date", property: "now", message: "Pass the instant in as an input." },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: "new Date() reads the clock; pass the instant in as an input.",
        },
      ],
    },
  },
  {
    // Node CommonJS helper scripts legitimately use require().
    files: ["scripts/**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  globalIgnores([
    "vendor/**",
    ".spa-dist/**",
    "apps/web/public/**",
    ".judgment/**",
    "brand/**",
    "**/.next/**",
    "**/out/**",
    "**/build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "**/next-env.d.ts",
  ]),
]);

export default eslintConfig;
