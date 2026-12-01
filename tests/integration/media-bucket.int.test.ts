import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { planMedia, uploadMedia, verifyBucket } from "../../scripts/upload-media.mjs";
import { dropBucket, localStorage, overwrite } from "./support/storage";

// A bucket of its own: the real `exercise-media` bucket may hold the owner's full set.
const BUCKET = "exercise-media-it-bucket";
const { url, storage } = localStorage();

function scaledDir(count: number): string {
  const root = mkdtempSync(join(tmpdir(), "media-bucket-"));
  for (const kind of ["still", "clip"]) mkdirSync(join(root, kind));
  for (let i = 1; i <= count; i++) {
    const id = String(i).padStart(4, "0");
    writeFileSync(
      join(root, "still", `${id}.webp`),
      Buffer.from(`RIFF-webp-${id}-`.repeat(40 + i)),
    );
    writeFileSync(join(root, "clip", `${id}.mp4`), Buffer.from(`ftyp-mp4-${id}-`.repeat(80 + i)));
  }
  return root;
}

beforeEach(() => dropBucket(BUCKET));
afterAll(() => dropBucket(BUCKET));

describe("RF-009 media bucket (local Supabase Storage)", () => {
  it("CA-062 after upload the bucket holds the same count of still/*.webp and clip/*.mp4 with matching sha256 (scaled-down set)", async () => {
    const dir = scaledDir(6);
    const result = await uploadMedia({ dir, storage, bucket: BUCKET });
    expect(result).toMatchObject({
      ok: true,
      counts: { still: 6, clip: 6 },
      uploaded: 12,
      skipped: 0,
    });
    const plan = await planMedia(dir);
    const bytes = await storage.get(BUCKET, "clip/0003.mp4");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      plan.find((entry) => entry.key === "clip/0003.mp4")!.sha256,
    );
  });

  it("RF-009 a rerun skips every object already stored with the same size and sha256 metadata", async () => {
    const dir = scaledDir(3);
    await uploadMedia({ dir, storage, bucket: BUCKET });
    const again = await uploadMedia({ dir, storage, bucket: BUCKET });
    expect(again).toMatchObject({ ok: true, uploaded: 0, skipped: 6 });
  });

  it("CA-062 the verification pass fails naming the file when a stored checksum differs", async () => {
    const dir = scaledDir(3);
    await uploadMedia({ dir, storage, bucket: BUCKET });
    await overwrite(BUCKET, "clip/0002.mp4", Buffer.from("corrupted bytes"), "video/mp4");
    const verdict = await verifyBucket({ plan: await planMedia(dir), storage, bucket: BUCKET });
    expect(verdict.ok).toBe(false);
    expect(verdict.errors.join("\n")).toContain("clip/0002.mp4");
    await expect(uploadMedia({ dir, storage, bucket: BUCKET })).rejects.toThrow("clip/0002.mp4");
  });

  it("RF-009 the bucket is private: an anonymous public URL answers 400/404 and the bytes are not served", async () => {
    await uploadMedia({ dir: scaledDir(1), storage, bucket: BUCKET });
    const anonymous = await fetch(`${url}/storage/v1/object/public/${BUCKET}/clip/0001.mp4`);
    expect([400, 404]).toContain(anonymous.status);
    expect(anonymous.headers.get("content-type")).not.toBe("video/mp4");
  });
});
