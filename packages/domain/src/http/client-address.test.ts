import { describe, expect, it } from "vitest";
import { normalizeClientAddress } from "./client-address";

describe("RF-001 client address normalization", () => {
  it("CA-088 two addresses in one /64 share a bucket", () => {
    const a = normalizeClientAddress("2001:db8:aaaa:bbbb:1:2:3:4");
    const b = normalizeClientAddress("2001:DB8:aaaa:bbbb::ffff");
    expect(a).toBe("2001:db8:aaaa:bbbb::/64");
    expect(b).toBe(a);
  });

  it("CA-088 two addresses in different /64s do not share a bucket", () => {
    expect(normalizeClientAddress("2001:db8:aaaa:bbbb::1")).not.toBe(
      normalizeClientAddress("2001:db8:aaaa:bbbc::1"),
    );
  });

  it("CA-088 an IPv4-mapped address throttles with its IPv4", () => {
    expect(normalizeClientAddress("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(normalizeClientAddress("::ffff:cb00:7109")).toBe("203.0.113.9");
    expect(normalizeClientAddress("[::FFFF:203.0.113.9]")).toBe("203.0.113.9");
    expect(normalizeClientAddress("203.0.113.9")).toBe("203.0.113.9");
  });

  it("CA-088 a malformed address counts as unknown and never throws", () => {
    for (const raw of [
      "",
      "  ",
      "not-an-ip",
      "1.2.3",
      "300.1.1.1",
      "1:2:3:4:5:6:7:8:9",
      ":::",
      "12345::1",
    ]) {
      expect(normalizeClientAddress(raw)).toBe("unknown");
    }
    expect(normalizeClientAddress(null)).toBe("unknown");
    expect(normalizeClientAddress(undefined)).toBe("unknown");
  });
});
