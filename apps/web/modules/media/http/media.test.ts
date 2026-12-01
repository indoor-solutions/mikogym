import { describe, expect, it } from "vitest";
import type { SessionRecord } from "../../session/ports";
import { StoreUnavailableError } from "../../shared/store-unavailable";
import { makeInMemoryMediaStore } from "../testing/in-memory";
import { makeMediaHandler } from "./media";

const STILL = Buffer.from("RIFF....WEBPVP8 still-bytes-0123456789");
const CLIP = Buffer.from("0123456789abcdefghijklmnopqrstuvwxyz"); // 36 bytes

const SESSION: SessionRecord = {
  profileId: "p1",
  admittedEmail: "ana@x.test",
  providerAuthAt: new Date(),
  expiresAt: new Date(Date.now() + 60_000),
};

function setup({ signedIn = true }: { signedIn?: boolean } = {}) {
  const store = makeInMemoryMediaStore({ "still/0001.webp": STILL, "clip/0001.mp4": CLIP });
  const handler = makeMediaHandler({
    session: async () => (signedIn ? SESSION : null),
    store,
  });
  const get = (kind: string, name: string, headers: Record<string, string> = {}) =>
    handler(new Request(`http://127.0.0.1:3003/exercise-media/${kind}/${name}`, { headers }), {
      kind,
      name,
    });
  return { store, get };
}

const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer());

describe("RF-009 GET /exercise-media/*", () => {
  describe("serving", () => {
    it("CA-059 an existing still answers 200 image/webp with bytes identical to the original", async () => {
      const response = await setup().get("still", "0001.webp");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(response.headers.get("content-length")).toBe(String(STILL.length));
      expect((await bytes(response)).equals(STILL)).toBe(true);
    });

    it("CA-060 an existing clip answers 200 video/mp4 with bytes identical to the original", async () => {
      const response = await setup().get("clip", "0001.mp4");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("video/mp4");
      expect((await bytes(response)).equals(CLIP)).toBe(true);
    });

    it("RF-009 cache headers per D4: private, 30 days, immutable, same-origin only, ranges advertised", async () => {
      const response = await setup().get("clip", "0001.mp4");
      expect(response.headers.get("cache-control")).toBe("private, max-age=2592000, immutable");
      expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(response.headers.get("accept-ranges")).toBe("bytes");
      expect(response.headers.get("location")).toBeNull();
    });
  });

  describe("names", () => {
    it("CA-061 a missing name answers 404", async () => {
      const response = await setup().get("still", "0002.webp");
      expect(response.status).toBe(404);
    });

    it("CA-061 a name outside the pattern answers 404 and never reaches the store", async () => {
      const { get, store } = setup();
      const cases: [string, string][] = [
        ["still", "12.webp"],
        ["still", "123456.webp"],
        ["still", "0001.webp.webp"],
        ["still", "..%2f0001.webp"],
        ["still", "../0001.webp"],
        ["still", "0001.png"],
        ["still", "0001.WEBP"],
        ["clip", "0001.mp4/"],
        ["gif", "0001.webp"],
        ["", "0001.webp"],
      ];
      for (const [kind, name] of cases) {
        expect((await get(kind, name)).status, `${kind}/${name}`).toBe(404);
      }
      expect(store.reads).toEqual([]);
    });

    it("CA-061 a .mp4 under still/ and a .webp under clip/ answer 404", async () => {
      const { get, store } = setup();
      expect((await get("still", "0001.mp4")).status).toBe(404);
      expect((await get("clip", "0001.webp")).status).toBe(404);
      expect(store.reads).toEqual([]);
    });
  });

  describe("session", () => {
    it("CA-070 without a session answers 401 not signed in and reveals no byte, no URL, no existence", async () => {
      const { get, store } = setup({ signedIn: false });
      const cases: [string, string][] = [
        ["clip", "0001.mp4"],
        ["clip", "9999.mp4"],
      ];
      for (const [kind, name] of cases) {
        const response = await get(kind, name);
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: "not signed in" });
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
      expect(store.reads).toEqual([]);
    });
  });

  describe("Range (A-10/B-07)", () => {
    it("CA-075 a Range request to a clip answers 206 with Content-Range, the slice length and the exact slice", async () => {
      const { get, store } = setup();
      const response = await get("clip", "0001.mp4", { range: "bytes=2-5" });
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe("bytes 2-5/36");
      expect(response.headers.get("content-length")).toBe("4");
      expect(response.headers.get("accept-ranges")).toBe("bytes");
      expect(response.headers.get("content-type")).toBe("video/mp4");
      expect((await bytes(response)).equals(CLIP.subarray(2, 6))).toBe(true);
      expect(store.reads).toEqual([{ key: "clip/0001.mp4", range: "bytes=2-5" }]);
    });

    it("CA-075 open-ended and suffix ranges are passed through and answered 206", async () => {
      const { get } = setup();
      const open = await get("clip", "0001.mp4", { range: "bytes=30-" });
      expect(open.status).toBe(206);
      expect(open.headers.get("content-range")).toBe("bytes 30-35/36");
      expect((await bytes(open)).equals(CLIP.subarray(30))).toBe(true);
      const suffix = await get("clip", "0001.mp4", { range: "bytes=-4" });
      expect(suffix.headers.get("content-range")).toBe("bytes 32-35/36");
      expect((await bytes(suffix)).equals(CLIP.subarray(32))).toBe(true);
    });

    it("CA-075 an unsatisfiable Range answers 416 with Content-Range bytes */size and no body bytes", async () => {
      const response = await setup().get("clip", "0001.mp4", { range: "bytes=500-600" });
      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */36");
      expect((await bytes(response)).length).toBe(0);
    });

    it("RF-009 a multi-range or malformed Range is answered with the full 200", async () => {
      const { get, store } = setup();
      for (const range of ["bytes=0-1,4-5", "items=0-1", "bytes=", "bytes=-"]) {
        const response = await get("clip", "0001.mp4", { range });
        expect(response.status, range).toBe(200);
        expect(response.headers.get("accept-ranges")).toBe("bytes");
        expect((await bytes(response)).equals(CLIP)).toBe(true);
      }
      expect(store.reads.every((read) => read.range === null)).toBe(true);
    });

    it("RF-009 the client request's abort signal reaches the store", async () => {
      const seen: AbortSignal[] = [];
      const handler = makeMediaHandler({
        session: async () => SESSION,
        store: {
          read: async (_key, _range, signal) => {
            if (signal) seen.push(signal);
            return null;
          },
        },
      });
      const client = new AbortController();
      await handler(
        new Request("http://127.0.0.1:3003/exercise-media/clip/0001.mp4", {
          signal: client.signal,
        }),
        { kind: "clip", name: "0001.mp4" },
      );
      expect(seen).toHaveLength(1);
      client.abort();
      expect(seen[0]!.aborted).toBe(true);
    });

    it("RF-009 a syntactically unsatisfiable Range (last before first) is ignored: full 200, never sent to the store", async () => {
      const { store, get } = setup();
      const response = await get("clip", "0001.mp4", { range: "bytes=5-2" });
      expect(response.status).toBe(200);
      expect((await bytes(response)).equals(CLIP)).toBe(true);
      expect(store.reads).toEqual([{ key: "clip/0001.mp4", range: null }]);
    });

    it("RF-009 the in-memory store ignores a range with last before first, like the handler", async () => {
      const store = makeInMemoryMediaStore({ "clip/0001.mp4": CLIP });
      const read = await store.read("clip/0001.mp4", "bytes=5-2");
      expect(read).toMatchObject({ status: 200, contentLength: CLIP.length });
    });

    it("RF-009 a 200 carries Accept-Ranges: bytes", async () => {
      const response = await setup().get("still", "0001.webp");
      expect(response.status).toBe(200);
      expect(response.headers.get("accept-ranges")).toBe("bytes");
    });
  });

  describe("outage (CA-082)", () => {
    it("CA-082 a Storage outage answers 503 service unavailable, never 404 or 401", async () => {
      const handler = makeMediaHandler({
        session: async () => SESSION,
        store: {
          read: async () => {
            throw new StoreUnavailableError(new Error("storage down"));
          },
        },
      });
      const response = await handler(
        new Request("http://127.0.0.1:3003/exercise-media/clip/0001.mp4"),
        {
          kind: "clip",
          name: "0001.mp4",
        },
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "service unavailable" });
    });

    it("CA-082 a session store outage answers 503, not 401", async () => {
      const handler = makeMediaHandler({
        session: async () => {
          throw new StoreUnavailableError(new Error("db down"));
        },
        store: makeInMemoryMediaStore({}),
      });
      const response = await handler(
        new Request("http://127.0.0.1:3003/exercise-media/clip/0001.mp4"),
        {
          kind: "clip",
          name: "0001.mp4",
        },
      );
      expect(response.status).toBe(503);
    });
  });
});
