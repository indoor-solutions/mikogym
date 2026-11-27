import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyVendor } from "../../scripts/verify-vendor.mjs";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

type Fixture = {
  files: Record<string, string>;
  manifest: Record<string, string>;
  patches?: string[];
  added?: string[];
};

/** Builds a throwaway vendor tree: `vendor/opengym/**`, a manifest and a PATCHES.md. */
function build({ files, manifest, patches = [], added = [] }: Fixture) {
  const root = mkdtempSync(join(tmpdir(), "verify-vendor-"));
  const vendorDir = join(root, "vendor", "opengym");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(vendorDir, path)), { recursive: true });
    writeFileSync(join(vendorDir, path), text);
  }
  writeFileSync(
    join(root, "vendor", "upstream-manifest.json"),
    JSON.stringify({ commit: "e4a68a94", files: manifest }),
  );
  const patchRows = patches.map((f, i) => `| P${i + 1} | ${f} | reason | upstream:1 |`).join("\n");
  const addedRows = added.map((f) => `| ${f} | reason |`).join("\n");
  writeFileSync(
    join(root, "vendor", "PATCHES.md"),
    [
      "# Patches",
      "",
      "## Patches",
      "",
      "| Id | File | Reason | Upstream ref |",
      "|---|---|---|---|",
      patchRows,
      "",
      "## Added files",
      "",
      "| File | Reason |",
      "|---|---|",
      addedRows,
      "",
    ].join("\n"),
  );
  return root;
}

describe("SCF-010 vendor integrity (scripts/verify-vendor.mjs)", () => {
  it("SCF-010 passes when every vendored file matches the manifest or is listed in PATCHES.md", () => {
    const root = build({
      files: { "api/a.js": "same", "frontend/b.js": "patched", "frontend/new.js": "added" },
      manifest: { "api/a.js": sha("same"), "frontend/b.js": sha("original b") },
      patches: ["frontend/b.js"],
      added: ["frontend/new.js"],
    });
    expect(verifyVendor({ root })).toEqual({ ok: true, errors: [] });
  });

  it("SCF-010 fails naming the file when an unlisted vendored file differs", () => {
    const root = build({
      files: { "api/a.js": "tampered" },
      manifest: { "api/a.js": sha("original") },
    });
    const result = verifyVendor({ root });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("api/a.js");
  });

  it("SCF-010 fails when an added file is not in the PATCHES.md Added files table", () => {
    const root = build({
      files: { "api/a.js": "same", "frontend/extra.js": "new" },
      manifest: { "api/a.js": sha("same") },
    });
    const result = verifyVendor({ root });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("frontend/extra.js");
  });

  it("SCF-010 ignores installed dependencies and build output (node_modules, dist)", () => {
    const root = build({
      files: {
        "api/a.js": "same",
        "frontend/node_modules/dep/index.js": "installed",
        "frontend/dist/index.html": "built",
      },
      manifest: { "api/a.js": sha("same") },
    });
    expect(verifyVendor({ root })).toEqual({ ok: true, errors: [] });
  });
});
