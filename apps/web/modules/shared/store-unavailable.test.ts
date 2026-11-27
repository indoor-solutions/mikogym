import { describe, expect, it } from "vitest";
import {
  StoreUnavailableError,
  guardStore,
  isStoreUnavailable,
  storeUnavailableResponse,
  withStoreGuard,
} from "./store-unavailable";

const coded = (code: string, name = "Error") => Object.assign(new Error(code), { code, name });

describe("CA-082 store unavailability classification", () => {
  it.each([
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "ENOTFOUND",
    "EPIPE",
    "CONNECT_TIMEOUT",
    "CONNECTION_CLOSED",
    "CONNECTION_DESTROYED",
    "CONNECTION_ENDED",
  ])("CA-082 driver code %s is an outage", (code) => {
    expect(isStoreUnavailable(coded(code))).toBe(true);
  });

  it.each(["08006", "53300", "57P01", "57P03", "58000"])(
    "CA-082 server SQLSTATE %s (connection, resources, shutdown) is an outage",
    (code) => {
      expect(isStoreUnavailable(coded(code, "PostgresError"))).toBe(true);
    },
  );

  it("CA-082 a constraint violation or a programming error is NOT an outage", () => {
    expect(isStoreUnavailable(coded("23505", "PostgresError"))).toBe(false);
    expect(isStoreUnavailable(coded("42P01", "PostgresError"))).toBe(false);
    expect(isStoreUnavailable(new TypeError("x is not a function"))).toBe(false);
    expect(isStoreUnavailable(null)).toBe(false);
  });

  it("CA-082 guardStore wraps an outage as StoreUnavailableError and rethrows anything else untouched", async () => {
    await expect(guardStore(() => Promise.reject(coded("ECONNREFUSED")))).rejects.toBeInstanceOf(
      StoreUnavailableError,
    );
    const bug = new TypeError("boom");
    await expect(guardStore(() => Promise.reject(bug))).rejects.toBe(bug);
    expect(await guardStore(async () => 7)).toBe(7);
  });

  it("CA-082 withStoreGuard turns StoreUnavailableError into 503 {error} no-store and lets other errors escape", async () => {
    const down = withStoreGuard(async (_request: Request): Promise<Response> => {
      throw new StoreUnavailableError(new Error("db"));
    });
    const response = await down(new Request("http://x.test/"));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "service unavailable" });

    const bug = new TypeError("boom");
    await expect(
      withStoreGuard(async (_request: Request): Promise<Response> => {
        throw bug;
      })(new Request("http://x.test/")),
    ).rejects.toBe(bug);
    expect(storeUnavailableResponse().status).toBe(503);
  });
});
