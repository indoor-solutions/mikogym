#!/usr/bin/env node
// SCF-010: every file under vendor/opengym matches vendor/upstream-manifest.json, or is listed in
// vendor/PATCHES.md ("Patches" table: modified upstream files; "Added files" table: files upstream lacks).
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

// Installed dependencies and the SPA build output are local artifacts, not vendored files.
const isArtifactDir = (name, dir) =>
  name === "node_modules" || (name === "dist" && dir.endsWith("frontend"));

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isArtifactDir(entry.name, dir)) out.push(...walk(full));
    } else if (entry.isFile()) out.push(full);
  }
  return out;
}

function vendoredFiles(root) {
  const vendorDir = join(root, "vendor", "opengym");
  return walk(vendorDir)
    .map((f) => relative(vendorDir, f).split("\\").join("/"))
    .sort();
}

/** First-column file names of the table under `## <heading>` (second column for "Patches"). */
function tableFiles(markdown, heading, column) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start === -1) return new Set();
  const files = new Set();
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (!line.startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    const cell = cells[column];
    if (!cell || cell === "File" || /^-+$/.test(cell)) continue;
    files.add(cell.replace(/^`|`$/g, ""));
  }
  return files;
}

export function buildManifest({ root, commit }) {
  const vendorDir = join(root, "vendor", "opengym");
  const files = {};
  for (const path of vendoredFiles(root)) files[path] = sha256(join(vendorDir, path));
  return { commit, files };
}

export function verifyVendor({ root }) {
  const manifest = JSON.parse(readFileSync(join(root, "vendor", "upstream-manifest.json"), "utf8"));
  const patchesMd = readFileSync(join(root, "vendor", "PATCHES.md"), "utf8");
  const patched = tableFiles(patchesMd, "Patches", 1);
  const added = tableFiles(patchesMd, "Added files", 0);
  const vendorDir = join(root, "vendor", "opengym");
  const present = new Set(vendoredFiles(root));
  const errors = [];

  for (const path of present) {
    const expected = manifest.files[path];
    if (expected === undefined) {
      if (!added.has(path))
        errors.push(`${path}: added file not listed in PATCHES.md "Added files"`);
    } else if (sha256(join(vendorDir, path)) !== expected && !patched.has(path)) {
      errors.push(
        `${path}: differs from upstream ${manifest.commit} and is not listed in PATCHES.md`,
      );
    }
  }
  for (const path of Object.keys(manifest.files)) {
    if (!present.has(path) && !patched.has(path)) {
      errors.push(`${path}: in the manifest but missing from vendor/opengym`);
    }
  }
  return { ok: errors.length === 0, errors };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  if (process.argv.includes("--write-manifest")) {
    const commit = process.argv[process.argv.indexOf("--write-manifest") + 1];
    const manifest = buildManifest({ root, commit });
    writeFileSync(join(root, "vendor", "upstream-manifest.json"), `${JSON.stringify(manifest)}\n`);
    console.log(`manifest written: ${Object.keys(manifest.files).length} files @ ${commit}`);
  } else {
    const { ok, errors } = verifyVendor({ root });
    if (!ok) {
      for (const e of errors) console.error(`verify-vendor: ${e}`);
      process.exit(1);
    }
    console.log("verify-vendor: ok");
  }
}
