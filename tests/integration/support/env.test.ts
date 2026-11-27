import { describe, expect, it } from "vitest";
import { parseIntegrationEnv, pooledDatabaseUrl } from "./env";

const DIRECT = "postgresql://postgres:postgres@127.0.0.1:55622/postgres";
const POOLED = "postgresql://postgres:postgres@127.0.0.1:55629/postgres";

describe("SCF-040 integration env", () => {
  it("SCF-040 fails loudly when DATABASE_URL is missing (never skips)", () => {
    expect(() => parseIntegrationEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseIntegrationEnv({ DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
  });

  it("SCF-040 rejects a DATABASE_URL that begins with a quote or does not parse", () => {
    expect(() => parseIntegrationEnv({ DATABASE_URL: `"${DIRECT}"` })).toThrow(/quote/i);
    expect(() => parseIntegrationEnv({ DATABASE_URL: "not a url" })).toThrow(/DATABASE_URL/);
  });

  it("SCF-040 returns the parsed value when it is clean", () => {
    expect(parseIntegrationEnv({ DATABASE_URL: DIRECT })).toEqual({ databaseUrl: DIRECT });
  });

  it("SCF-040 pooledDatabaseUrl() throws naming DATABASE_URL_POOLED when it is missing (never skips, never falls back)", () => {
    expect(() => pooledDatabaseUrl({ DATABASE_URL: DIRECT })).toThrow(/DATABASE_URL_POOLED/);
    expect(() => pooledDatabaseUrl({ DATABASE_URL: DIRECT, DATABASE_URL_POOLED: "" })).toThrow(
      /DATABASE_URL_POOLED/,
    );
  });

  it("RNF pooledDatabaseUrl throws when DATABASE_URL_POOLED does not target port 55629", () => {
    expect(() => pooledDatabaseUrl({ DATABASE_URL_POOLED: DIRECT })).toThrow(/55629/);
    expect(() =>
      pooledDatabaseUrl({
        DATABASE_URL_POOLED: "postgresql://postgres:postgres@127.0.0.1/postgres",
      }),
    ).toThrow(/55629/);
  });

  it("RNF pooledDatabaseUrl returns the pooled URL when it targets port 55629", () => {
    expect(pooledDatabaseUrl({ DATABASE_URL_POOLED: POOLED })).toBe(POOLED);
  });
});
