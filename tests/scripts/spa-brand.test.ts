import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dist = join(root, ".spa-dist");
const read = (file: string) => readFileSync(join(dist, file), "utf8");

// Reads the output of a real `pnpm build:spa` (VITE_MIKOGYM=1). Fails loudly when it is missing.
describe("RF-008 P3 brand build", () => {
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
