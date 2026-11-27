import { describe, expect, it } from "vitest";
import * as domain from "@mikogym/domain";

describe("SCF-001 domain package", () => {
  it("SCF-001 exports a pure module importable from the unit project", () => {
    expect(typeof domain).toBe("object");
    expect(Object.keys(domain)).toContain("DOMAIN_PACKAGE");
    expect(domain.DOMAIN_PACKAGE).toBe("@mikogym/domain");
  });
});
