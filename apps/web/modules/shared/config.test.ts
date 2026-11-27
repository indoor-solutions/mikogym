import { describe, expect, it } from "vitest";
import { parseConfig } from "./config";

const VALID = {
  DATABASE_URL: "postgresql://u:p@127.0.0.1:55622/postgres",
  ORIGIN: "https://mikogym.example.test",
};

describe("SCF-021 config", () => {
  it("SCF-021 fails fast naming the missing variable (DATABASE_URL, ORIGIN)", () => {
    expect(() => parseConfig({ ORIGIN: VALID.ORIGIN })).toThrow(/DATABASE_URL/);
    expect(() => parseConfig({ DATABASE_URL: VALID.DATABASE_URL })).toThrow(/ORIGIN/);
    expect(() => parseConfig({ ...VALID, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
  });

  it("SCF-021 accepts https and loopback http origins and strips a trailing slash", () => {
    expect(parseConfig(VALID).origin).toBe("https://mikogym.example.test");
    expect(parseConfig({ ...VALID, ORIGIN: "http://127.0.0.1:3003/" }).origin).toBe(
      "http://127.0.0.1:3003",
    );
    expect(parseConfig({ ...VALID, ORIGIN: "http://localhost:3003" }).origin).toBe(
      "http://localhost:3003",
    );
  });

  it("SCF-021 refuses an http ORIGIN that is not loopback", () => {
    expect(() => parseConfig({ ...VALID, ORIGIN: "http://mikogym.example.test" })).toThrow(
      /ORIGIN.*loopback/,
    );
  });
});
