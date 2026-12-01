import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUCKET,
  planMedia,
  resolveTarget,
  uploadMedia,
  verifyBucket,
  type MediaStorage,
} from "../../scripts/upload-media.mjs";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** A throwaway `catalogue/media` tree: `still/*` and `clip/*` with deterministic, distinct bytes per file. */
function mediaDir(files: Record<string, Uint8Array | string>): string {
  const root = mkdtempSync(join(tmpdir(), "upload-media-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

function scaledSet(count: number): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (let i = 1; i <= count; i++) {
    const id = String(i).padStart(4, "0");
    files[`still/${id}.webp`] = Buffer.from(`webp-bytes-${id}`.repeat(10 + i));
    files[`clip/${id}.mp4`] = Buffer.from(`mp4-bytes-${id}`.repeat(20 + i));
  }
  return files;
}

type Call = { op: string; key?: string };

/** In-memory Storage with the semantics the script relies on: private bucket, `upsert:false`, size and sha256 metadata. */
function fakeStorage() {
  const objects = new Map<string, { bytes: Buffer; sha256: string }>();
  const calls: Call[] = [];
  const bucket: { created?: { isPublic: boolean; mimeTypes: string[] } } = {};
  let inflight = 0;
  let maxInflight = 0;
  const storage: MediaStorage = {
    async ensureBucket(_name, options) {
      calls.push({ op: "ensureBucket" });
      bucket.created ??= options;
    },
    async stat(_bucket, key) {
      calls.push({ op: "stat", key });
      const found = objects.get(key);
      return found ? { size: found.bytes.length, sha256: found.sha256 } : null;
    },
    async put(_bucket, key, bytes, meta) {
      calls.push({ op: "put", key });
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inflight--;
      if (objects.has(key)) throw new Error(`409 ${key} already exists`);
      expect(meta.cacheControl).toBe(2592000);
      objects.set(key, { bytes: Buffer.from(bytes), sha256: meta.sha256 });
    },
    async list(_bucket, prefix) {
      return [...objects.keys()]
        .filter((k) => k.startsWith(`${prefix}/`))
        .map((k) => k.slice(prefix.length + 1));
    },
    async get(_bucket, key) {
      const found = objects.get(key);
      if (!found) throw new Error(`missing ${key}`);
      return Buffer.from(found.bytes);
    },
  };
  return { storage, objects, calls, bucket, maxInflight: () => maxInflight };
}

describe("RF-009 upload-media", () => {
  describe("name rules", () => {
    it("RF-009 refuses names outside ^\\d{4,5}\\.(webp|mp4)$ and never re-encodes", async () => {
      for (const bad of [
        "still/12.webp",
        "still/0001.png",
        "clip/0001.webp",
        "still/abcd.webp",
        "still/123456.webp",
      ]) {
        const dir = mediaDir({ "still/0001.webp": "ok", [bad]: "x" });
        await expect(planMedia(dir)).rejects.toThrow(bad);
      }
      await expect(planMedia(mediaDir({ "gif/0001.webp": "x" }))).rejects.toThrow("gif");

      const files = scaledSet(2);
      const fake = fakeStorage();
      await uploadMedia({ dir: mediaDir(files), storage: fake.storage, bucket: BUCKET });
      for (const [key, bytes] of Object.entries(files)) {
        expect(fake.objects.get(key)?.bytes.equals(Buffer.from(bytes))).toBe(true);
        expect(fake.objects.get(key)?.sha256).toBe(sha(bytes));
      }
    });

    it("RF-009 accepts 4 and 5 digit names", async () => {
      const plan = await planMedia(
        mediaDir({ "still/0001.webp": "a", "still/12345.webp": "b", "clip/9999.mp4": "c" }),
      );
      expect(plan.map((e) => e.key).sort()).toEqual([
        "clip/9999.mp4",
        "still/0001.webp",
        "still/12345.webp",
      ]);
    });
  });

  describe("upload", () => {
    it("CA-062 after upload the bucket holds the same count of still/*.webp and clip/*.mp4 (scaled-down set, same rules)", async () => {
      const fake = fakeStorage();
      const result = await uploadMedia({
        dir: mediaDir(scaledSet(12)),
        storage: fake.storage,
        bucket: BUCKET,
      });
      expect(await fake.storage.list(BUCKET, "still")).toHaveLength(12);
      expect(await fake.storage.list(BUCKET, "clip")).toHaveLength(12);
      expect(result).toMatchObject({
        ok: true,
        counts: { still: 12, clip: 12 },
        uploaded: 24,
        skipped: 0,
      });
      expect(fake.bucket.created).toEqual({
        isPublic: false,
        mimeTypes: ["image/webp", "video/mp4"],
      });
    });

    it("RF-009 uploads with concurrency 8 at most", async () => {
      const fake = fakeStorage();
      await uploadMedia({ dir: mediaDir(scaledSet(20)), storage: fake.storage, bucket: BUCKET });
      expect(fake.maxInflight()).toBeGreaterThan(1);
      expect(fake.maxInflight()).toBeLessThanOrEqual(8);
    });

    it("RF-009 a rerun skips objects whose size and sha256 match and uploads only what is missing", async () => {
      const files = scaledSet(3);
      const dir = mediaDir(files);
      const fake = fakeStorage();
      await uploadMedia({ dir, storage: fake.storage, bucket: BUCKET });
      fake.objects.delete("clip/0002.mp4");
      fake.calls.length = 0;
      const result = await uploadMedia({ dir, storage: fake.storage, bucket: BUCKET });
      expect(fake.calls.filter((c) => c.op === "put").map((c) => c.key)).toEqual(["clip/0002.mp4"]);
      expect(result).toMatchObject({ ok: true, uploaded: 1, skipped: 5 });
    });

    it("RF-009 never overwrites an existing object with different content, and names it", async () => {
      const dir = mediaDir(scaledSet(2));
      const fake = fakeStorage();
      fake.objects.set("still/0001.webp", {
        bytes: Buffer.from("something else"),
        sha256: sha(Buffer.from("something else")),
      });
      await expect(uploadMedia({ dir, storage: fake.storage, bucket: BUCKET })).rejects.toThrow(
        "still/0001.webp",
      );
      expect(fake.objects.get("still/0001.webp")?.bytes.toString()).toBe("something else");
    });
  });

  describe("verification pass", () => {
    it("CA-062 the verification pass fails naming the file when a checksum differs", async () => {
      const dir = mediaDir(scaledSet(3));
      const fake = fakeStorage();
      await uploadMedia({ dir, storage: fake.storage, bucket: BUCKET });
      const tampered = fake.objects.get("clip/0002.mp4")!;
      fake.objects.set("clip/0002.mp4", { ...tampered, bytes: Buffer.from("tampered") });
      const verdict = await verifyBucket({
        plan: await planMedia(dir),
        storage: fake.storage,
        bucket: BUCKET,
      });
      expect(verdict.ok).toBe(false);
      expect(verdict.errors.join("\n")).toContain("clip/0002.mp4");
      expect(verdict.errors.join("\n")).not.toContain("clip/0001.mp4");
    });

    it("CA-062 the verification pass fails naming a file the bucket lacks", async () => {
      const dir = mediaDir(scaledSet(2));
      const fake = fakeStorage();
      await uploadMedia({ dir, storage: fake.storage, bucket: BUCKET });
      fake.objects.delete("still/0002.webp");
      const verdict = await verifyBucket({
        plan: await planMedia(dir),
        storage: fake.storage,
        bucket: BUCKET,
      });
      expect(verdict.ok).toBe(false);
      expect(verdict.errors.join("\n")).toContain("still/0002.webp");
      expect(verdict.counts).toEqual({ still: 1, clip: 2 });
    });

    it("CA-062 uploadMedia rejects naming the file when its own verification finds a mismatch", async () => {
      const dir = mediaDir(scaledSet(2));
      const fake = fakeStorage();
      const corrupting: MediaStorage = {
        ...fake.storage,
        get: async (b, key) =>
          key === "clip/0001.mp4" ? Buffer.from("corrupt") : fake.storage.get(b, key),
      };
      await expect(uploadMedia({ dir, storage: corrupting, bucket: BUCKET })).rejects.toThrow(
        "clip/0001.mp4",
      );
    });
  });

  describe("target safety", () => {
    const base = { SUPABASE_URL: "http://127.0.0.1:55621", SUPABASE_SECRET_KEY: "k" };

    it("RF-009 names the missing variable", () => {
      expect(() => resolveTarget({ SUPABASE_SECRET_KEY: "k" }, [])).toThrow("SUPABASE_URL");
      expect(() => resolveTarget({ SUPABASE_URL: base.SUPABASE_URL }, [])).toThrow(
        "SUPABASE_SECRET_KEY",
      );
    });

    it("RF-009 accepts a loopback Supabase URL and refuses any other host unless --hosted is passed", () => {
      expect(resolveTarget(base, [])).toMatchObject({
        url: "http://127.0.0.1:55621",
        hosted: false,
      });
      const hosted = { ...base, SUPABASE_URL: "https://abc.supabase.co" };
      expect(() => resolveTarget(hosted, [])).toThrow("--hosted");
      expect(resolveTarget(hosted, ["--hosted"])).toMatchObject({ hosted: true });
    });
  });
});
