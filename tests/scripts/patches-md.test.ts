import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const md = readFileSync(join(root, "vendor", "PATCHES.md"), "utf8");

function patchRows() {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => l.trim() === "## Patches");
  const rows: { id: string; file: string }[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (!line.startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells[0] === "Id" || /^-+$/.test(cells[0] ?? "")) continue;
    rows.push({ id: cells[0] ?? "", file: cells[1] ?? "" });
  }
  return rows;
}

describe("SCF-010 vendor/PATCHES.md bookkeeping", () => {
  it("SCF-010 every patch id in the Patches table is unique", () => {
    const ids = patchRows().map((r) => r.id);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dupes).toEqual([]);
  });

  it("SCF-010 the file cell of every patch row is one bare path to a file under vendor/opengym", () => {
    for (const { id, file } of patchRows()) {
      expect(file, `${id}: file cell`).toMatch(/^`[^` ()]+`$/);
      const path = file.slice(1, -1);
      expect(existsSync(join(root, "vendor", "opengym", path)), `${id}: ${path} exists`).toBe(true);
    }
  });
});
