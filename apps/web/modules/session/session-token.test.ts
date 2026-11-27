import { describe, expect, it } from "vitest";
import { generateToken, hashToken } from "./session-token";

describe("RF-002 session token", () => {
  it("CA-010 a token is 32 random bytes in base64url and hashes to 32 bytes of SHA-256", () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(token);
    // SHA-256 of "abc" (FIPS 180-2 worked example), an independent literal.
    expect(hashToken("abc").toString("hex")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
