#!/usr/bin/env node
// RF-009 / T4.1: uploads the exercise media (`still/*.webp`, `clip/*.mp4`) unmodified to the private Supabase Storage
// bucket `exercise-media`, then runs a verification pass (counts per prefix and sha256 of every object through download).
//
//   SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/upload-media.mjs <catalogue/media dir> [--hosted]
//
// The input is a local clone of the upstream media directory, never committed. A target that is not loopback is a hosted
// project and is refused unless `--hosted` is passed explicitly. Safe to rerun: objects whose size and sha256 match are
// skipped, and an object with different content is never overwritten (`upsert:false`).
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const BUCKET = "exercise-media";
export const MEDIA_NAME = /^\d{4,5}\.(webp|mp4)$/;

const KINDS = {
  still: { extension: "webp", contentType: "image/webp" },
  clip: { extension: "mp4", contentType: "video/mp4" },
};
const MIME_TYPES = ["image/webp", "video/mp4"];
const CACHE_CONTROL_SECONDS = 2_592_000; // 30 days
const DEFAULT_CONCURRENCY = 8;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Runs `worker` over `items` with at most `limit` in flight; rejects with the first failure. */
async function pool(items, limit, worker) {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(lanes);
}

/** Validates the directory layout and names, and fingerprints every file. Never reads a file as anything but bytes. */
export async function planMedia(dir) {
  const entries = [];
  for (const top of await readdir(dir, { withFileTypes: true })) {
    if (top.name.startsWith(".")) continue;
    const spec = KINDS[top.name];
    if (!top.isDirectory() || !spec) {
      throw new Error(`${top.name}: not a media directory (expected only still/ and clip/)`);
    }
    for (const file of await readdir(join(dir, top.name), { withFileTypes: true })) {
      if (file.name.startsWith(".")) continue;
      const key = `${top.name}/${file.name}`;
      if (
        !file.isFile() ||
        !MEDIA_NAME.test(file.name) ||
        !file.name.endsWith(`.${spec.extension}`)
      ) {
        throw new Error(
          `${key}: name outside ^\\d{4,5}\\.(webp|mp4)$ or wrong extension for ${top.name}/`,
        );
      }
      const path = join(dir, key);
      entries.push({
        kind: top.name,
        name: file.name,
        key,
        path,
        size: (await stat(path)).size,
        sha256: sha256(await readFile(path)),
        contentType: spec.contentType,
      });
    }
  }
  return entries.sort((a, b) => a.key.localeCompare(b.key));
}

/** Counts per prefix and sha256 of every planned object through download. Collects every failure, naming the file. */
export async function verifyBucket({
  plan,
  storage,
  bucket = BUCKET,
  concurrency = DEFAULT_CONCURRENCY,
}) {
  const errors = [];
  const counts = { still: 0, clip: 0 };
  for (const kind of Object.keys(counts)) {
    const names = await storage.list(bucket, kind);
    counts[kind] = names.filter((name) => MEDIA_NAME.test(name)).length;
    const expected = plan.filter((entry) => entry.kind === kind).length;
    if (counts[kind] !== expected) {
      errors.push(`${kind}/: bucket holds ${counts[kind]} files, expected ${expected}`);
    }
  }
  await pool(plan, concurrency, async (entry) => {
    try {
      const stored = await storage.get(bucket, entry.key);
      if (sha256(stored) !== entry.sha256)
        errors.push(`${entry.key}: sha256 differs from the original`);
    } catch (error) {
      errors.push(`${entry.key}: unreadable (${error instanceof Error ? error.message : error})`);
    }
  });
  return { ok: errors.length === 0, counts, errors: errors.sort() };
}

/** Creates the private bucket if absent, uploads what is missing, then verifies. Throws naming the failing file. */
export async function uploadMedia({
  dir,
  storage,
  bucket = BUCKET,
  concurrency = DEFAULT_CONCURRENCY,
  log = () => {},
}) {
  const plan = await planMedia(dir);
  await storage.ensureBucket(bucket, { isPublic: false, mimeTypes: MIME_TYPES });
  let uploaded = 0;
  let skipped = 0;
  await pool(plan, concurrency, async (entry) => {
    const existing = await storage.stat(bucket, entry.key);
    if (existing) {
      if (existing.size !== entry.size || existing.sha256 !== entry.sha256) {
        throw new Error(
          `${entry.key}: exists in the bucket with different content; refusing to overwrite`,
        );
      }
      skipped++;
      return;
    }
    await storage.put(bucket, entry.key, await readFile(entry.path), {
      contentType: entry.contentType,
      sha256: entry.sha256,
      cacheControl: CACHE_CONTROL_SECONDS,
    });
    uploaded++;
    if (uploaded % 500 === 0) log(`uploaded ${uploaded}`);
  });
  log(`uploaded ${uploaded}, skipped ${skipped}; verifying ${plan.length} files`);
  const verdict = await verifyBucket({ plan, storage, bucket, concurrency });
  if (!verdict.ok) throw new Error(`verification failed:\n${verdict.errors.join("\n")}`);
  return { ...verdict, uploaded, skipped };
}

/** Reads the target from the environment. A non-loopback URL is a hosted project and needs `--hosted`. */
export function resolveTarget(env, argv) {
  const rawUrl = env.SUPABASE_URL?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  if (!rawUrl) throw new Error("SUPABASE_URL is required");
  if (!secretKey) throw new Error("SUPABASE_SECRET_KEY is required");
  const url = new URL(rawUrl);
  const hosted = !LOOPBACK_HOSTS.has(url.hostname);
  if (hosted && !argv.includes("--hosted")) {
    throw new Error(`${url.origin} is not loopback: pass --hosted to upload to a hosted project`);
  }
  return { url: rawUrl.replace(/\/+$/, ""), secretKey, hosted };
}

/** Supabase Storage over its REST API (the same calls supabase-js makes), with no dependency. */
export function createStorageClient({ url, secretKey, fetch: doFetch = fetch }) {
  const base = `${url.replace(/\/+$/, "")}/storage/v1`;
  const auth = { authorization: `Bearer ${secretKey}`, apikey: secretKey };
  const encode = (key) => key.split("/").map(encodeURIComponent).join("/");

  /** Storage reports most failures as HTTP 400 with the real status in the JSON body. */
  async function failure(response, what) {
    const text = await response.text().catch(() => "");
    let body = {};
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    const status = Number(body.statusCode ?? response.status);
    return { status, error: new Error(`${what}: ${status} ${body.message ?? text.slice(0, 200)}`) };
  }

  return {
    async ensureBucket(name, { isPublic, mimeTypes }) {
      const found = await doFetch(`${base}/bucket/${encodeURIComponent(name)}`, { headers: auth });
      if (found.ok) {
        const bucket = await found.json();
        if (bucket.public !== isPublic) {
          throw new Error(
            `bucket ${name} exists with public=${bucket.public}; expected public=${isPublic}`,
          );
        }
        return;
      }
      const missing = await failure(found, `get bucket ${name}`);
      if (missing.status !== 404) throw missing.error;
      const created = await doFetch(`${base}/bucket`, {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ id: name, name, public: isPublic, allowed_mime_types: mimeTypes }),
      });
      if (!created.ok) throw (await failure(created, `create bucket ${name}`)).error;
    },

    async stat(bucket, key) {
      const response = await doFetch(`${base}/object/info/${bucket}/${encode(key)}`, {
        headers: auth,
      });
      if (response.ok) {
        const info = await response.json();
        return { size: info.size, sha256: info.metadata?.sha256 ?? null };
      }
      const failed = await failure(response, `stat ${key}`);
      if (failed.status === 404) return null;
      throw failed.error;
    },

    async put(bucket, key, bytes, { contentType, sha256: digest, cacheControl }) {
      const form = new FormData();
      form.append("cacheControl", String(cacheControl));
      form.append("metadata", JSON.stringify({ sha256: digest }));
      form.append("", new Blob([bytes], { type: contentType }), key.split("/").pop());
      const response = await doFetch(`${base}/object/${bucket}/${encode(key)}`, {
        method: "POST",
        headers: { ...auth, "x-upsert": "false" },
        body: form,
      });
      if (!response.ok) throw (await failure(response, `upload ${key}`)).error;
    },

    async list(bucket, prefix) {
      const names = [];
      for (let offset = 0; ; offset += 1000) {
        const response = await doFetch(`${base}/object/list/${bucket}`, {
          method: "POST",
          headers: { ...auth, "content-type": "application/json" },
          body: JSON.stringify({
            prefix,
            limit: 1000,
            offset,
            sortBy: { column: "name", order: "asc" },
          }),
        });
        if (!response.ok) throw (await failure(response, `list ${prefix}`)).error;
        const page = await response.json();
        names.push(...page.map((object) => object.name));
        if (page.length < 1000) return names;
      }
    },

    async get(bucket, key) {
      const response = await doFetch(`${base}/object/authenticated/${bucket}/${encode(key)}`, {
        headers: auth,
      });
      if (!response.ok) throw (await failure(response, `download ${key}`)).error;
      return Buffer.from(await response.arrayBuffer());
    },
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const dir = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!dir) {
    console.error("usage: node scripts/upload-media.mjs <catalogue/media dir> [--hosted]");
    process.exit(2);
  }
  try {
    const target = resolveTarget(process.env, process.argv.slice(2));
    const storage = createStorageClient({ url: target.url, secretKey: target.secretKey });
    const result = await uploadMedia({ dir, storage, log: (line) => console.log(line) });
    console.log(
      `upload-media: ok (${result.counts.still} still, ${result.counts.clip} clip; uploaded ${result.uploaded}, skipped ${result.skipped})`,
    );
  } catch (error) {
    console.error(`upload-media: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
