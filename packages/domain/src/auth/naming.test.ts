import { describe, expect, it } from "vitest";
import { nameFor, nameKey } from "./naming";

const none = () => false;
const suffix = () => "zz99";

describe("RF-004 initial profile name", () => {
  it("CA-023 takes the first non-blank of name, preferred_username, nickname, e-mail local part", () => {
    expect(nameFor({ name: "Ana", preferred_username: "ana2" }, none, suffix)).toBe("Ana");
    expect(nameFor({ name: "  ", preferred_username: "ana2" }, none, suffix)).toBe("ana2");
    expect(nameFor({ nickname: "Nick", email: "x@y.test" }, none, suffix)).toBe("Nick");
    expect(nameFor({ email: "beto.p@example.test" }, none, suffix)).toBe("beto.p");
  });

  it("CA-023 falls back to Lifter", () => {
    expect(nameFor({}, none, suffix)).toBe("Lifter");
    expect(nameFor({ name: "\u0001\u007f" }, none, suffix)).toBe("Lifter");
  });

  it("CA-024 appends ' 2' then ' 3' on a case/accent-folded collision", () => {
    const taken = new Set([nameKey("Ana"), nameKey("ana 2")]);
    const isTaken = (n: string) => taken.has(nameKey(n));
    expect(nameFor({ name: "ANA" }, isTaken, suffix)).toBe("ANA 3");
    expect(nameFor({ name: "Ana" }, (n) => n === "Ana", suffix)).toBe("Ana 2");
  });

  it("CA-024 folds NFKC and case in nameKey (upstream api/password.js:117)", () => {
    expect(nameKey("  ＡＮＡ ")).toBe("ana");
  });

  it("CA-024 after 999 collisions uses the injected suffix", () => {
    expect(nameFor({ name: "Ana" }, () => true, suffix)).toBe("Ana zz99");
  });

  it("CA-025 strips control characters and trims to 36 characters", () => {
    expect(nameFor({ name: " A\u0000n\u001fa\u007f " }, none, suffix)).toBe("Ana");
    const long = "x".repeat(50);
    expect(nameFor({ name: long }, none, suffix)).toBe("x".repeat(36));
  });
});
