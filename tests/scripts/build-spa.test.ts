import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertMikogymBuild, copySpa, spaBuildEnv } from "../../scripts/build-spa.mjs";

function fixtureDist(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "build-spa-"));
  const dist = join(root, "dist");
  const out = join(root, "public");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), text);
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, ".gitkeep"), "");
  writeFileSync(join(out, "stale.js"), "stale");
  return { dist, out };
}

describe("SCF-020 build-spa", () => {
  it("SCF-020 copies index.html, sw.js (stamped, no __BUILD__) and assets into apps/web/public", () => {
    const { dist, out } = fixtureDist({
      "index.html": "<html></html>",
      "sw.js": "const CACHE = 'opengym-rt-abc123'",
      "assets/app-1.js": "console.log(1)",
      "manifest.json": "{}",
    });
    copySpa({ distDir: dist, publicDir: out });
    expect(readFileSync(join(out, "index.html"), "utf8")).toBe("<html></html>");
    expect(readFileSync(join(out, "sw.js"), "utf8")).not.toContain("__BUILD__");
    expect(existsSync(join(out, "assets", "app-1.js"))).toBe(true);
    expect(existsSync(join(out, ".gitkeep"))).toBe(true);
    expect(existsSync(join(out, "stale.js"))).toBe(false);
  });

  it("SCF-020 refuses a dist whose sw.js still carries the __BUILD__ placeholder", () => {
    const { dist, out } = fixtureDist({
      "index.html": "<html></html>",
      "sw.js": "const CACHE = 'opengym-rt-__BUILD__'",
    });
    expect(() => copySpa({ distDir: dist, publicDir: out })).toThrow(/__BUILD__/);
  });

  it("SCF-020 refuses to run when VITE_MIKOGYM is not 1", () => {
    expect(() => assertMikogymBuild({})).toThrow(/VITE_MIKOGYM/);
    expect(() => assertMikogymBuild({ VITE_MIKOGYM: "0" })).toThrow(/VITE_MIKOGYM/);
    expect(() => assertMikogymBuild({ VITE_MIKOGYM: "1" })).not.toThrow();
  });
});

describe("RF-008 P4 build-spa source URL", () => {
  it("CA-056 spaBuildEnv sets VITE_MIKOGYM=1 and defaults VITE_SOURCE_URL to the mikogym repository, keeping an explicit one", () => {
    const def = spaBuildEnv({});
    expect(def.VITE_MIKOGYM).toBe("1");
    expect(def.VITE_SOURCE_URL).toBe("https://github.com/indoor-solutions/mikogym");
    expect(spaBuildEnv({ VITE_SOURCE_URL: "https://example.test/x" }).VITE_SOURCE_URL).toBe(
      "https://example.test/x",
    );
    expect(spaBuildEnv({ VITE_SOURCE_URL: "" }).VITE_SOURCE_URL).toBe(
      "https://github.com/indoor-solutions/mikogym",
    );
  });
});
