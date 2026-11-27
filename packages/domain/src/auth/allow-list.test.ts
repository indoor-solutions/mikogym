import { describe, expect, it } from "vitest";
import { admits, parseAllowList } from "./allow-list";

describe("RF-001 allow-list", () => {
  const list = parseAllowList("Ana@Example.test, beto@example.test");

  it("CA-003 admits a listed e-mail regardless of letter case", () => {
    expect(admits({ email: "ANA@example.TEST", emailVerified: true }, list)).toBe(true);
    expect(admits({ email: "  beto@example.test ", emailVerified: true }, list)).toBe(true);
  });

  it("CA-004 denies a listed e-mail when email_verified is false or missing", () => {
    expect(admits({ email: "ana@example.test", emailVerified: false }, list)).toBe(false);
    expect(
      admits(
        { email: "ana@example.test" } as unknown as { email: string; emailVerified: boolean },
        list,
      ),
    ).toBe(false);
  });

  it("RF-001 denies an e-mail that is not listed", () => {
    expect(admits({ email: "eve@example.test", emailVerified: true }, list)).toBe(false);
  });

  it("RF-001 refuses a list with more than 4 addresses at config parse", () => {
    expect(() => parseAllowList("a@x.test,b@x.test,c@x.test,d@x.test,e@x.test")).toThrow(
      /at most 4/,
    );
    expect(parseAllowList("a@x.test,b@x.test,c@x.test,d@x.test").size).toBe(4);
  });
});
