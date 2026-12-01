import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { uploadMedia } from "../../scripts/upload-media.mjs";
import { makeSupabaseMediaStore } from "@/modules/media/adapters/supabase-media-store";
import { makeMediaHandler } from "@/modules/media/http/media";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";
import { dropBucket, localStorage } from "./support/storage";

// A bucket of its own: the real `exercise-media` bucket may hold the owner's full set.
const BUCKET = "exercise-media-it-route";
const ORIGIN = "http://127.0.0.1:3003";
const sql = connect();
const sessions = makePostgresSessionStore(sql);
const allowList = parseAllowList("ana@x.test");
const { url, secretKey, storage } = localStorage();

const session = (request: Request) =>
  resolveSession({ store: sessions, origin: ORIGIN, allowList }, request.headers.get("cookie"));
const handler = makeMediaHandler({
  session,
  store: makeSupabaseMediaStore({ url, secretKey, bucket: BUCKET }),
});

const STILL = Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ".repeat(30));
const CLIP = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + 3) % 256));

let token: string;

beforeAll(async () => {
  await dropBucket(BUCKET);
  const dir = mkdtempSync(join(tmpdir(), "media-route-"));
  mkdirSync(join(dir, "still"));
  mkdirSync(join(dir, "clip"));
  writeFileSync(join(dir, "still", "0001.webp"), STILL);
  writeFileSync(join(dir, "clip", "0001.mp4"), CLIP);
  await uploadMedia({ dir, storage, bucket: BUCKET });
});
afterAll(async () => {
  await dropBucket(BUCKET);
  await sql.end();
});
beforeEach(async () => {
  await truncateAll(sql);
  const profileId = newProfileId();
  await sql`insert into public.profiles (id, name, name_key, google_sub) values (${profileId}, 'Ana', ${`k-${profileId}`}, ${`s-${profileId}`})`;
  token = generateToken();
  await sessions.create({
    tokenHash: hashToken(token),
    profileId,
    admittedEmail: "ana@x.test",
    providerAuthAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  });
});

const get = (kind: string, name: string, headers: Record<string, string> = {}, cookie = true) =>
  handler(
    new Request(`${ORIGIN}/exercise-media/${kind}/${name}`, {
      headers: { ...(cookie ? { cookie: `gymsid=${token}` } : {}), ...headers },
    }),
    { kind, name },
  );
const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer());

describe("RF-009 GET /exercise-media/* against local Storage", () => {
  it("CA-059 an existing still answers 200 image/webp with bytes identical to the original", async () => {
    const response = await get("still", "0001.webp");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect((await bytes(response)).equals(STILL)).toBe(true);
  });

  it("CA-060 an existing clip answers 200 video/mp4 with bytes identical to the original", async () => {
    const response = await get("clip", "0001.mp4");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("content-length")).toBe(String(CLIP.length));
    expect((await bytes(response)).equals(CLIP)).toBe(true);
  });

  it("CA-061 a missing object answers 404 and a malformed name answers 404", async () => {
    expect((await get("clip", "0002.mp4")).status).toBe(404);
    expect((await get("still", "0001.mp4")).status).toBe(404);
    expect((await get("still", "..%2f0001.webp")).status).toBe(404);
  });

  it("CA-070 without a session answers 401 and no bytes, for an existing and a missing name alike", async () => {
    for (const name of ["0001.mp4", "0002.mp4"]) {
      const response = await get("clip", name, {}, false);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "not signed in" });
    }
  });

  it("RF-009 cache headers per D4 and no redirect to Storage", async () => {
    const response = await get("clip", "0001.mp4");
    expect(response.headers.get("cache-control")).toBe("private, max-age=2592000, immutable");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("location")).toBeNull();
  });

  it("CA-075 a Range request to a clip answers 206 with the exact slice", async () => {
    const response = await get("clip", "0001.mp4", { range: "bytes=100-299" });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(`bytes 100-299/${CLIP.length}`);
    expect(response.headers.get("content-length")).toBe("200");
    expect((await bytes(response)).equals(CLIP.subarray(100, 300))).toBe(true);
    const tail = await get("clip", "0001.mp4", { range: "bytes=-16" });
    expect(tail.status).toBe(206);
    expect((await bytes(tail)).equals(CLIP.subarray(CLIP.length - 16))).toBe(true);
  });

  it("CA-075 an unsatisfiable Range answers 416 with Content-Range */size, and a multi-range is answered with the full 200", async () => {
    const beyond = await get("clip", "0001.mp4", { range: `bytes=${CLIP.length + 5}-` });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get("content-range")).toBe(`bytes */${CLIP.length}`);
    const multi = await get("clip", "0001.mp4", { range: "bytes=0-1,10-11" });
    expect(multi.status).toBe(200);
    expect((await bytes(multi)).equals(CLIP)).toBe(true);
  });

  it("RF-009 a Range with last before first is ignored and answered with the full 200", async () => {
    const response = await get("clip", "0001.mp4", { range: "bytes=5-2" });
    expect(response.status).toBe(200);
    expect((await bytes(response)).equals(CLIP)).toBe(true);
  });

  it("CA-082 an unreachable Storage answers 503 service unavailable, not 404", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const down = makeMediaHandler({
      session,
      store: makeSupabaseMediaStore({ url: `http://127.0.0.1:${port}`, secretKey, bucket: BUCKET }),
    });
    const response = await down(
      new Request(`${ORIGIN}/exercise-media/clip/0001.mp4`, {
        headers: { cookie: `gymsid=${token}` },
      }),
      { kind: "clip", name: "0001.mp4" },
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "service unavailable" });
  });

  it("RF-009 local Storage tells a missing bucket (NoSuchBucket) from a missing object (NoSuchKey) by code", async () => {
    const headers = { authorization: `Bearer ${secretKey}`, apikey: secretKey };
    const probe = async (bucket: string, key: string) => {
      const response = await fetch(`${url}/storage/v1/object/authenticated/${bucket}/${key}`, {
        headers,
      });
      return (await response.json()) as { statusCode: string; error: string; code: string };
    };
    expect(await probe("no-such-bucket-it", "clip/0001.mp4")).toMatchObject({
      statusCode: "404",
      code: "NoSuchBucket",
    });
    expect(await probe(BUCKET, "clip/9999.mp4")).toMatchObject({
      statusCode: "404",
      code: "NoSuchKey",
    });
  });

  it("RF-009 a missing bucket is a loud failure, never a 404 (misconfiguration)", async () => {
    const wrong = makeMediaHandler({
      session,
      store: makeSupabaseMediaStore({ url, secretKey, bucket: "no-such-bucket-it" }),
    });
    await expect(
      wrong(
        new Request(`${ORIGIN}/exercise-media/clip/0001.mp4`, {
          headers: { cookie: `gymsid=${token}` },
        }),
        { kind: "clip", name: "0001.mp4" },
      ),
    ).rejects.toThrow(/Bucket not found/);
  });
});
