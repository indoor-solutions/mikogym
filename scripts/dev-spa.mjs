#!/usr/bin/env node
// `pnpm dev:spa`: Next backend on 3003 plus the upstream Vite dev server on 5173, which proxies /api and
// /exercise-media to Next (vendor/opengym/frontend/vite.config.js, API_TARGET / MEDIA_TARGET).
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NEXT = "http://127.0.0.1:3003";
const SPA = "http://127.0.0.1:5173";

const children = [
  spawn("pnpm", ["--filter", "@mikogym/web", "dev"], {
    stdio: "inherit",
    env: { ...process.env, ORIGIN: SPA },
  }),
  spawn(
    "npm",
    ["--prefix", join(root, "vendor/opengym/frontend"), "run", "dev", "--", "--host", "127.0.0.1"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        VITE_MIKOGYM: "1",
        API_TARGET: NEXT,
        MEDIA_TARGET: NEXT,
        API_ORIGIN: SPA,
      },
    },
  ),
];

const stop = () => children.forEach((c) => c.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
children[0].on("exit", stop);
children[1].on("exit", stop);
