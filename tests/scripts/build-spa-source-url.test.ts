import { describe, expect, it } from "vitest";
import { spaBuildEnv } from "../../scripts/build-spa.mjs";

describe("RNF-010 build-spa source URL normalisation", () => {
  it("RNF-010 spaBuildEnv trims trailing slashes so the NOTICE link is never //blob/main", () => {
    expect(spaBuildEnv({ VITE_SOURCE_URL: "https://example.test/x/" }).VITE_SOURCE_URL).toBe(
      "https://example.test/x",
    );
    expect(spaBuildEnv({ VITE_SOURCE_URL: "https://example.test/x///" }).VITE_SOURCE_URL).toBe(
      "https://example.test/x",
    );
  });

  it("RNF-010 a source URL that is only slashes falls back to the default, never to an empty offer", () => {
    expect(spaBuildEnv({ VITE_SOURCE_URL: "/" }).VITE_SOURCE_URL).toBe(
      "https://github.com/indoor-solutions/mikogym",
    );
  });

  it("RNF-010 control: a URL without a trailing slash is kept as it is", () => {
    expect(spaBuildEnv({ VITE_SOURCE_URL: "https://example.test/x" }).VITE_SOURCE_URL).toBe(
      "https://example.test/x",
    );
  });
});
