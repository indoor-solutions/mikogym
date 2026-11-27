import { describe, expect, it } from "vitest";
import { csrfDecision } from "./csrf";

const ORIGIN = "https://mikogym.example.test";
const post = (secFetchSite: string | null, origin: string | null) =>
  csrfDecision({ method: "POST", secFetchSite, origin }, ORIGIN);

describe("RF-010 CSRF decision", () => {
  it("CA-063 refuses Sec-Fetch-Site cross-site", () => {
    expect(post("cross-site", null)).toBe(false);
  });
  it("CA-064 refuses Sec-Fetch-Site same-site", () => {
    expect(post("same-site", null)).toBe(false);
  });
  it("CA-065 accepts Sec-Fetch-Site same-origin and none", () => {
    expect(post("same-origin", null)).toBe(true);
    expect(post("none", "https://evil.test")).toBe(true);
  });
  it("CA-066 refuses a foreign Origin when Sec-Fetch-Site is absent, ignoring trailing slashes", () => {
    expect(post(null, "https://evil.test")).toBe(false);
    expect(post(null, `${ORIGIN}/`)).toBe(true);
    expect(post(null, ORIGIN)).toBe(true);
  });
  it("CA-067 accepts a request with neither Sec-Fetch-Site nor Origin", () => {
    expect(post(null, null)).toBe(true);
  });
  it("RF-010 always accepts GET, HEAD and OPTIONS", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(
        csrfDecision({ method, secFetchSite: "cross-site", origin: "https://evil.test" }, ORIGIN),
      ).toBe(true);
    }
  });
});
