import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const srs = read("docs/srs/SRS.md");
const plan = read("docs/plans/mikogym-v1-plan.md");

/** The CA bullet line (`- CA-xxx: ...`) of an SRS acceptance criterion. */
const criterion = (id: string) => srs.split("\n").find((line) => line.startsWith(`- ${id}:`));

/** Expands `CA-079..CA-083` ranges and plain ids found in plan section 10. */
function planSection10Ids(): Set<string> {
  const start = plan.indexOf("## 10. Requirement to task to test traceability");
  const end = plan.indexOf("## 11.", start);
  const ids = new Set<string>();
  for (const row of plan.slice(start, end).split("\n")) {
    const match = row.match(/^\| (CA-\d{3})(?:\.\.(CA-\d{3}))? \|/);
    if (!match) continue;
    const from = Number(match[1]!.slice(3));
    const to = Number((match[2] ?? match[1])!.slice(3));
    for (let n = from; n <= to; n++) ids.add(`CA-${String(n).padStart(3, "0")}`);
  }
  return ids;
}

describe("SRS-001 SRS 0.2 amendment (tests/scripts/srs-amendment.test.ts)", () => {
  it("SRS-001 version header reads 0.2 and CA-070..CA-091 each have a Given/When/Then", () => {
    // Owner-approved 2026-11-27: the 0.2 amendment must be applied; later versions (0.3+) keep it.
    const header = srs.match(/\*\*Versión y fecha:\*\* (\d+)\.(\d+) \//);
    expect(header, "version header is missing").not.toBeNull();
    const [major, minor] = [Number(header![1]), Number(header![2])];
    expect(major > 0 || minor >= 2, `version ${major}.${minor} predates the 0.2 amendment`).toBe(
      true,
    );
    expect(srs).toMatch(/^\| 0\.2 \/ 2026-11-26 \|/m);
    for (let n = 70; n <= 91; n++) {
      const id = `CA-0${n}`;
      const line = criterion(id);
      expect(line, `${id} is missing`).toBeDefined();
      expect(line, `${id} Given/When/Then`).toMatch(
        /^- CA-\d{3}: Dad[oa]s? .+, cuando .+, entonces /,
      );
    }
  });

  it("SRS-001 CA-008 contains no nonce; CA-052 says 'Iniciar sesión con Google'; CA-054 has no SW cache names", () => {
    expect(criterion("CA-008")).not.toMatch(/nonce/i);
    expect(criterion("CA-008")).toMatch(/code_challenge_method=S256/i);
    expect(criterion("CA-008")).toContain("cookie de flujo");
    expect(criterion("CA-052")).toContain("Iniciar sesión con Google");
    expect(criterion("CA-052")).not.toContain("Continuar con Google");
    expect(criterion("CA-054")).not.toMatch(/service worker|caché|cache/i);
    expect(criterion("CA-054")).toContain("manifest.json");
    // The RF-001 entry fields no longer promise a nonce either.
    const rf001 = srs.slice(
      srs.indexOf("**ID y módulo:** RF-001"),
      srs.indexOf("**ID y módulo:** RF-002"),
    );
    expect(rf001).not.toMatch(/nonce/i);
  });

  it("SRS-001 RNF-002 and RNF-008 state 4,000,000 bytes and the SRS 0.2 text says 3,900,000 bytes (never '3.9 MB'); PD-03 states same-origin session-checked proxy", () => {
    const row = (id: string) => srs.split("\n").find((line) => line.startsWith(`| ${id} `)) ?? "";
    expect(row("RNF-002")).toContain("4,000,000 bytes");
    expect(row("RNF-002")).toContain("3,900,000 bytes");
    expect(row("RNF-008")).toContain("4,000,000 bytes");
    expect(row("RNF-008")).not.toMatch(/5 MB/);
    expect(srs).not.toMatch(/3[.,]9 ?MB/i);
    const pd03 = srs.split("\n").find((line) => line.startsWith("| PD-03")) ?? "";
    expect(pd03).toMatch(/proxy/i);
    expect(pd03).toMatch(/mismo origen/i);
    expect(pd03).toMatch(/sesión/i);
    expect(pd03).not.toMatch(/302/);
  });

  it("SRS-001 the reauth requirement states prompt=select_account", () => {
    const rf006 = srs.slice(
      srs.indexOf("**ID y módulo:** RF-006"),
      srs.indexOf("**ID y módulo:** RF-007"),
    );
    expect(rf006).toContain("prompt=select_account");
    expect(rf006).not.toContain("prompt=login");
    expect(srs).not.toContain("prompt=login");
  });

  it("SRS-001 every CA id in SRS 0.2 appears in plan section 10", () => {
    const inSrs = new Set(srs.match(/^- (CA-\d{3}):/gm)?.map((m) => m.slice(2, 8)));
    expect(inSrs.size).toBeGreaterThanOrEqual(91);
    const inPlan = planSection10Ids();
    for (const id of inSrs) expect(inPlan.has(id), `${id} missing from plan section 10`).toBe(true);
  });
});
