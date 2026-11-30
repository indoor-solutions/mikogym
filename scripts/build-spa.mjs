#!/usr/bin/env node
// SCF-020: build the vendored openGym SPA with the mikogym flag and copy it into apps/web/public.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function assertMikogymBuild(env) {
  if (env.VITE_MIKOGYM !== "1") {
    throw new Error(
      "build-spa refuses to run: VITE_MIKOGYM must be 1 (every patch is gated behind it, D7)",
    );
  }
}

// RF-008 P4 / PD-05: the repository the Settings footer offers as the AGPL source. Pending owner confirmation.
export const DEFAULT_SOURCE_URL = "https://github.com/indoor-solutions/mikogym";

/** The environment of the SPA build: the flag on and the source URL the footer links to. */
export function spaBuildEnv(env) {
  return {
    ...env,
    VITE_MIKOGYM: env.VITE_MIKOGYM ?? "1",
    // No trailing slash: the footer appends "/blob/main/NOTICE.md" to it.
    VITE_SOURCE_URL: (env.VITE_SOURCE_URL ?? "").replace(/\/+$/, "") || DEFAULT_SOURCE_URL,
  };
}

/** Replaces the contents of publicDir (keeping .gitkeep) with the built SPA. */
export function copySpa({ distDir, publicDir }) {
  for (const required of ["index.html", "sw.js"]) {
    if (!existsSync(join(distDir, required)))
      throw new Error(`SPA build is missing ${required} in ${distDir}`);
  }
  if (readFileSync(join(distDir, "sw.js"), "utf8").includes("__BUILD__")) {
    throw new Error("sw.js still carries the __BUILD__ placeholder: the build did not stamp it");
  }
  mkdirSync(publicDir, { recursive: true });
  for (const entry of readdirSync(publicDir)) {
    if (entry !== ".gitkeep") rmSync(join(publicDir, entry), { recursive: true, force: true });
  }
  cpSync(distDir, publicDir, { recursive: true });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const env = spaBuildEnv(process.env);
  assertMikogymBuild(env);
  const distDir = join(root, ".spa-dist");
  // --emptyOutDir: the outDir is outside the Vite root, so stale assets would otherwise survive.
  const build = spawnSync(
    "npm",
    [
      "--prefix",
      join(root, "vendor/opengym/frontend"),
      "run",
      "build",
      "--",
      "--outDir",
      distDir,
      "--emptyOutDir",
    ],
    { stdio: "inherit", env },
  );
  if (build.status !== 0) process.exit(build.status ?? 1);
  copySpa({ distDir, publicDir: join(root, "apps/web/public") });
  console.log("build-spa: copied .spa-dist into apps/web/public");
}
