import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dist = join(root, ".spa-dist");
const read = (file: string) => readFileSync(join(dist, file), "utf8");
const brandDir = join(root, "brand");

function newestMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(full) : statSync(full).mtimeMs);
  }
  return newest;
}

// Reads the output of a real `pnpm build:spa` (VITE_MIKOGYM=1). Fails loudly when it is missing.
describe("RF-008 P3 brand build", () => {
  it("CA-054 the build output is not older than vendor/opengym/frontend/src or brand/ (rebuild with pnpm build:spa)", () => {
    expect(existsSync(join(dist, "index.html"))).toBe(true);
    const built = statSync(join(dist, "index.html")).mtimeMs;
    const sources = Math.max(
      newestMtime(join(root, "vendor", "opengym", "frontend", "src")),
      newestMtime(brandDir),
    );
    expect(
      built,
      ".spa-dist is stale: run `pnpm build:spa` before this test",
    ).toBeGreaterThanOrEqual(sources);
  });

  it("CA-054 the mikogym build's index.html has title and apple-mobile-web-app-title mikogym and theme-color #0c0e12", () => {
    expect(existsSync(join(dist, "index.html"))).toBe(true);
    const html = read("index.html");
    expect(html).toContain("<title>mikogym</title>");
    expect(html).toMatch(/<meta name="apple-mobile-web-app-title" content="mikogym">/);
    expect(html).toMatch(/<meta name="theme-color" content="#0c0e12">/);
    expect(html).not.toMatch(/openGym/);
  });

  it("CA-054 manifest.json name/short_name are mikogym and every icon file exists in the output", () => {
    const manifest = JSON.parse(read("manifest.json"));
    expect(manifest.name).toBe("mikogym");
    expect(manifest.short_name).toBe("mikogym");
    expect(manifest.theme_color).toBe("#0c0e12");
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) expect(existsSync(join(dist, icon.src))).toBe(true);
    expect(existsSync(join(dist, "icon-180.png"))).toBe(true);
  });

  it("CA-054 icon-180.png and icon-512.png in the output are byte-equal to the brand/ icons, as is every manifest icon", () => {
    const bytes = (path: string) => readFileSync(path);
    for (const size of ["180", "512"]) {
      const built = join(dist, `icon-${size}.png`);
      const brand = join(brandDir, `mikogym-icon-${size}.png`);
      expect(existsSync(brand)).toBe(true);
      expect(bytes(built).equals(bytes(brand)), `icon-${size}.png is not the mikogym icon`).toBe(
        true,
      );
    }
    const manifest = JSON.parse(read("manifest.json"));
    for (const icon of manifest.icons) {
      const brand = join(brandDir, `mikogym-${icon.src}`);
      expect(existsSync(brand), `no brand/ source for manifest icon ${icon.src}`).toBe(true);
      expect(bytes(join(dist, icon.src)).equals(bytes(brand))).toBe(true);
    }
  });

  it("CA-054 sw.js cache names stay opengym-* (D8) and are stamped", () => {
    const sw = read("sw.js");
    expect(sw).toMatch(/const CACHE = 'opengym-rt-[0-9a-f]{10}'/);
    expect(sw).not.toContain("__BUILD__");
  });

  it("CA-056 the built bundle carries the mikogym source URL and the NOTICE.md path", () => {
    const assets = readdirSync(join(dist, "assets")).filter((f) => f.endsWith(".js"));
    const bundle = assets.map((f) => read(join("assets", f))).join("\n");
    expect(bundle).toContain("https://github.com/indoor-solutions/mikogym");
    expect(bundle).toContain("/blob/main/NOTICE.md");
  });
});
