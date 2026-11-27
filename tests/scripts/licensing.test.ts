import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const sha = (path: string) =>
  createHash("sha256")
    .update(readFileSync(new URL(`../../${path}`, import.meta.url)))
    .digest("hex");

// sha256 of `api/sync-stamps.js` at upstream openGym e4a68a94 (from `git show e4a68a94:api/sync-stamps.js`).
const UPSTREAM_SYNC_STAMPS_SHA256 =
  "291bfec83dceb651bc000a13464642aa4abcfd336b063fcc50a29694be037e17";

describe("SCF-011 sync-stamps reuse", () => {
  it("SCF-011 vendor/opengym/api/sync-stamps.js is byte-identical to upstream e4a68a94", () => {
    expect(sha("vendor/opengym/api/sync-stamps.js")).toBe(UPSTREAM_SYNC_STAMPS_SHA256);
  });
});

describe("RF-008 licensing", () => {
  it("CA-058 LICENSE is AGPL-3.0, NOTICE.md and upstream copyright notices are present", () => {
    const license = read("LICENSE");
    expect(license).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
    expect(license).toContain("Version 3, 19 November 2007");
    expect(sha("LICENSE")).toBe(sha("vendor/opengym/LICENSE"));

    const notice = read("NOTICE.md");
    expect(notice).toContain("openGym — Copyright (C) 2026 Duarte Santos.");
    expect(notice).toContain("Gym visual");
    expect(notice).toContain("Copyright (c) 2026 Melih Colpan");
    expect(notice).toMatch(/^## mikogym$/m);
    // The upstream notice is kept verbatim at the top of the root notice.
    expect(notice.startsWith(read("vendor/opengym/NOTICE.md").trimEnd())).toBe(true);
  });

  it("CA-058 brand/ is all rights reserved and says so (ADR 0009)", () => {
    const brand = read("brand/LICENSE.md");
    expect(brand).toMatch(/all rights reserved/i);
    expect(read("NOTICE.md")).toContain("brand/");
  });
});
