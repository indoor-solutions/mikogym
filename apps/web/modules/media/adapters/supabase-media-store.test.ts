import { describe, expect, it } from "vitest";
import { StoreUnavailableError } from "../../shared/store-unavailable";
import { makeSupabaseMediaStore } from "./supabase-media-store";

type Call = { url: string; headers: Record<string, string> };

function adapter(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const store = makeSupabaseMediaStore({
    url: "http://127.0.0.1:55621/",
    secretKey: "secret-key",
    bucket: "exercise-media",
    fetch: async (input, init) => {
      const call = { url: String(input), headers: Object.fromEntries(new Headers(init?.headers)) };
      calls.push(call);
      return answer(call);
    },
  });
  return { store, calls };
}

const storageError = (
  statusCode: string,
  error: string,
  message = error,
  status = 400,
  code?: string,
) =>
  new Response(JSON.stringify({ statusCode, error, message, ...(code ? { code } : {}) }), {
    status,
    headers: { "content-type": "application/json" },
  });

const text = async (stream: ReadableStream<Uint8Array>) => new Response(stream).text();

describe("RF-009 Supabase media store adapter", () => {
  it("RF-009 reads through the authenticated object endpoint with the secret key and no range by default", async () => {
    const { store, calls } = adapter(
      () => new Response("0123456789", { headers: { "content-length": "10" } }),
    );
    const read = await store.read("clip/0001.mp4", null);
    expect(calls[0]!.url).toBe(
      "http://127.0.0.1:55621/storage/v1/object/authenticated/exercise-media/clip/0001.mp4",
    );
    expect(calls[0]!.headers).toMatchObject({
      authorization: "Bearer secret-key",
      apikey: "secret-key",
    });
    expect(calls[0]!.headers.range).toBeUndefined();
    expect(read).toMatchObject({ status: 200, contentLength: 10, contentRange: null });
    expect(read?.status === 200 && (await text(read.body))).toBe("0123456789");
  });

  it("CA-075 passes the Range header through and reports the 206 slice", async () => {
    const { store, calls } = adapter(
      () =>
        new Response("2345", {
          status: 206,
          headers: { "content-length": "4", "content-range": "bytes 2-5/10" },
        }),
    );
    const read = await store.read("clip/0001.mp4", "bytes=2-5");
    expect(calls[0]!.headers.range).toBe("bytes=2-5");
    expect(read).toMatchObject({ status: 206, contentLength: 4, contentRange: "bytes 2-5/10" });
  });

  it("CA-075 a 416 from Storage carries the object size read from the info endpoint", async () => {
    const { store, calls } = adapter((call) =>
      call.url.includes("/object/info/")
        ? new Response(JSON.stringify({ size: 10 }), {
            headers: { "content-type": "application/json" },
          })
        : storageError("416", "invalid_range", "invalid range provided", 416),
    );
    expect(await store.read("clip/0001.mp4", "bytes=50-60")).toEqual({ status: 416, size: 10 });
    expect(calls[1]!.url).toBe(
      "http://127.0.0.1:55621/storage/v1/object/info/exercise-media/clip/0001.mp4",
    );
  });

  it("CA-075 a 416 whose size cannot be read is still a 416", async () => {
    const { store } = adapter((call) =>
      call.url.includes("/object/info/")
        ? storageError("500", "boom", "boom", 500)
        : storageError("416", "invalid_range", "x", 416),
    );
    expect(await store.read("clip/0001.mp4", "bytes=50-60")).toEqual({ status: 416, size: null });
  });

  it("CA-061 a missing object is null, whether Storage says 404 in the body (HTTP 400) or in the status", async () => {
    const hidden = adapter(() => storageError("404", "not_found", "Object not found"));
    expect(await hidden.store.read("clip/9999.mp4", null)).toBeNull();
    const plain = adapter(() => storageError("404", "not_found", "Object not found", 404));
    expect(await plain.store.read("clip/9999.mp4", null)).toBeNull();
  });

  it("RF-009 a missing bucket is a misconfiguration (500), never a 404 and never an outage", async () => {
    const { store } = adapter(() => storageError("404", "Bucket not found"));
    const failure = await store.read("clip/0001.mp4", null).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(StoreUnavailableError);
    expect((failure as Error).message).toContain("Bucket not found");
  });

  it("RF-009 a missing bucket is told apart by its error code, not only by the message text", async () => {
    const { store } = adapter(() =>
      storageError("404", "not_found", "The specified bucket does not exist", 400, "NoSuchBucket"),
    );
    const failure = await store.read("clip/0001.mp4", null).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(StoreUnavailableError);
  });

  it("CA-061 a missing object is null when Storage names it NoSuchKey, and an unrecognised 404 stays loud", async () => {
    const object = adapter(() =>
      storageError("404", "not_found", "Object not found", 400, "NoSuchKey"),
    );
    expect(await object.store.read("clip/9999.mp4", null)).toBeNull();
    const unknown = adapter(() => storageError("404", "weird", "who knows", 404));
    await expect(unknown.store.read("clip/9999.mp4", null)).rejects.toThrow(/Storage refused/);
  });

  it("RF-009 a refused key (401/403) is a misconfiguration (500), never a 404", async () => {
    const { store } = adapter(() => storageError("403", "Unauthorized", "Invalid Compact JWS"));
    const failure = await store.read("clip/0001.mp4", null).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(StoreUnavailableError);
  });

  it("CA-082 a 5xx from Storage is an outage", async () => {
    const { store } = adapter(() => new Response("bad gateway", { status: 502 }));
    await expect(store.read("clip/0001.mp4", null)).rejects.toBeInstanceOf(StoreUnavailableError);
  });

  it("CA-082 a 429 or 408 from Storage is an outage, whether in the HTTP status or in the body", async () => {
    for (const [code, status] of [
      ["429", 429],
      ["429", 400],
      ["408", 408],
      ["408", 400],
    ] as const) {
      const { store } = adapter(() => storageError(code, "slow_down", "try later", status));
      await expect(store.read("clip/0001.mp4", null)).rejects.toBeInstanceOf(StoreUnavailableError);
    }
  });

  it("CA-082 the timeout bounds only the wait for response headers, not the body stream", async () => {
    const store = makeSupabaseMediaStore({
      url: "http://127.0.0.1:55621",
      secretKey: "k",
      bucket: "exercise-media",
      timeoutMs: 30,
      fetch: async (_input, init) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
            setTimeout(() => {
              controller.enqueue(new TextEncoder().encode("late-bytes"));
              controller.close();
            }, 120);
          },
        });
        return new Response(body, { headers: { "content-length": "10" } });
      },
    });
    const read = await store.read("clip/0001.mp4", null);
    expect(read?.status === 200 && (await text(read.body))).toBe("late-bytes");
  });

  it("CA-082 a Storage that never sends headers within the timeout is an outage", async () => {
    const store = makeSupabaseMediaStore({
      url: "http://127.0.0.1:55621",
      secretKey: "k",
      bucket: "exercise-media",
      timeoutMs: 30,
      fetch: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    });
    await expect(store.read("clip/0001.mp4", null)).rejects.toBeInstanceOf(StoreUnavailableError);
  });

  it("RF-009 aborting the caller signal aborts the Storage fetch", async () => {
    let seen: AbortSignal | null | undefined;
    const store = makeSupabaseMediaStore({
      url: "http://127.0.0.1:55621",
      secretKey: "k",
      bucket: "exercise-media",
      fetch: async (_input, init) => {
        seen = init?.signal;
        return new Response("x", { headers: { "content-length": "1" } });
      },
    });
    const client = new AbortController();
    await store.read("clip/0001.mp4", null, client.signal);
    expect(seen?.aborted).toBe(false);
    client.abort();
    expect(seen?.aborted).toBe(true);
  });

  it("CA-082 an unreachable Storage is an outage", async () => {
    const store = makeSupabaseMediaStore({
      url: "http://127.0.0.1:1",
      secretKey: "k",
      bucket: "exercise-media",
      fetch: async () => {
        throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      },
    });
    await expect(store.read("clip/0001.mp4", null)).rejects.toBeInstanceOf(StoreUnavailableError);
  });
});
