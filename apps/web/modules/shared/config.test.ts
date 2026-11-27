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

describe("RF-001 config allow-list", () => {
  it("RF-001 parses ALLOWED_EMAILS into the allow-list at config parse and refuses more than four", () => {
    const parsed = parseConfig({ ...VALID, ALLOWED_EMAILS: "Ana@x.test, beto@x.test" });
    expect([...parsed.allowList]).toEqual(["ana@x.test", "beto@x.test"]);
    expect(parseConfig(VALID).allowList.size).toBe(0);
    expect(() =>
      parseConfig({ ...VALID, ALLOWED_EMAILS: "a@x.test,b@x.test,c@x.test,d@x.test,e@x.test" }),
    ).toThrow(/at most 4/);
  });

  it("RF-001 carries the identity-provider settings and flags a Vercel runtime", () => {
    const parsed = parseConfig({
      ...VALID,
      AUTH_IDENTITY_PROVIDER: "supabase",
      SUPABASE_URL: "http://127.0.0.1:55621",
      SUPABASE_PUBLISHABLE_KEY: "pk",
      SUPABASE_SECRET_KEY: "sk",
      VERCEL: "1",
      ALLOWED_EMAILS: "ana@x.test",
    });
    expect(parsed.supabase).toEqual({
      url: "http://127.0.0.1:55621",
      publishableKey: "pk",
      secretKey: "sk",
    });
    expect(parsed.onVercel).toBe(true);
    expect(parseConfig(VALID).onVercel).toBe(false);
    expect(parseConfig(VALID).supabase).toBeNull();
  });

  it("CA-090 an empty ALLOWED_EMAILS on Vercel fails fast naming ALLOWED_EMAILS", () => {
    expect(() => parseConfig({ ...VALID, VERCEL: "1" })).toThrow(/ALLOWED_EMAILS/);
    expect(() => parseConfig({ ...VALID, VERCEL: "1", ALLOWED_EMAILS: " , " })).toThrow(
      /ALLOWED_EMAILS/,
    );
    expect(
      parseConfig({ ...VALID, VERCEL: "1", ALLOWED_EMAILS: "ana@x.test" }).allowList.size,
    ).toBe(1);
  });

  it("CA-090 an empty ALLOWED_EMAILS off Vercel (local, test) stays accepted", () => {
    expect(parseConfig(VALID).allowList.size).toBe(0);
  });
});
