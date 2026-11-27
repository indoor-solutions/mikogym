import { describe, expect, it } from "vitest";
import type { IdentityProvider } from "../ports";
import { selectIdentityProvider } from "./select-identity-provider";

const supabase = { name: "supabase" } as unknown as IdentityProvider;
const fake = { name: "fake" } as unknown as IdentityProvider;
const factories = { supabase: () => supabase, fake: () => fake };

describe("RF-001 identity provider selection", () => {
  it("RF-001 refuses the fake provider when VERCEL_ENV is set or ORIGIN is not loopback", () => {
    const base = { AUTH_IDENTITY_PROVIDER: "fake", ORIGIN: "http://127.0.0.1:3003" };
    expect(selectIdentityProvider(base, factories)).toBe(fake); // control: loopback and no VERCEL_ENV
    expect(() => selectIdentityProvider({ ...base, VERCEL_ENV: "preview" }, factories)).toThrow(
      /VERCEL_ENV/,
    );
    expect(() =>
      selectIdentityProvider({ ...base, ORIGIN: "https://mikogym.example.test" }, factories),
    ).toThrow(/loopback/);
    expect(() => selectIdentityProvider({ AUTH_IDENTITY_PROVIDER: "fake" }, factories)).toThrow(
      /loopback/,
    );
  });

  it("RF-001 defaults to Supabase and rejects an unknown provider name", () => {
    expect(selectIdentityProvider({ ORIGIN: "https://x.test" }, factories)).toBe(supabase);
    expect(() => selectIdentityProvider({ AUTH_IDENTITY_PROVIDER: "okta" }, factories)).toThrow(
      /must be/,
    );
  });
});
