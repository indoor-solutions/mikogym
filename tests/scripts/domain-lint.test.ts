import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const DOMAIN_FILE = "packages/domain/src/fixture.ts";

async function lintDomain(code: string) {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(code, { filePath: DOMAIN_FILE });
  return result!.messages;
}

describe("SCF-002 domain purity lint", () => {
  it("SCF-002 rejects an import of next, react, postgres or server-only in packages/domain", async () => {
    for (const specifier of ["next/server", "react", "postgres", "server-only"]) {
      const messages = await lintDomain(`import x from "${specifier}";\nexport const y = x;\n`);
      expect(
        messages.some((m) => m.ruleId === "no-restricted-imports"),
        `expected no-restricted-imports for ${specifier}`,
      ).toBe(true);
    }
  });

  it("SCF-002 rejects Math.random and Date.now in packages/domain", async () => {
    const messages = await lintDomain(
      "export const a = Math.random();\nexport const b = Date.now();\nexport const c = new Date();\n",
    );
    const flagged = messages.filter(
      (m) => m.ruleId === "no-restricted-properties" || m.ruleId === "no-restricted-syntax",
    );
    expect(flagged).toHaveLength(3);
  });
});
