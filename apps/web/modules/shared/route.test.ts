import { describe, expect, it, vi } from "vitest";
import { readJsonBody } from "./read-json-body";
import { withMutation } from "./route";

const ORIGIN = "https://mikogym.example.test";
const MAX = 1000;

function req(init: {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
}): Request {
  return new Request(`${ORIGIN}/api/data`, {
    method: init.method ?? "PUT",
    headers: init.headers,
    body: init.body ?? null,
    // @ts-expect-error Node fetch needs duplex for stream bodies
    duplex: "half",
  });
}

const jsonHeaders = { "content-type": "application/json" };

function guarded() {
  const handler = vi.fn(async () => new Response("handled", { status: 200 }));
  const route = withMutation(handler, () => ORIGIN);
  return { handler, route };
}

describe("RF-010 CSRF guard on mutating routes", () => {
  it("CA-063 PUT with Sec-Fetch-Site cross-site answers 403 origin-mismatch with expected ORIGIN and never calls the handler", async () => {
    const { handler, route } = guarded();
    const res = await route(req({ headers: { "sec-fetch-site": "cross-site" }, body: "{}" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "cross-origin request refused",
      code: "origin-mismatch",
      expected: ORIGIN,
    });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(handler).not.toHaveBeenCalled();
  });

  it("CA-064 POST with Sec-Fetch-Site same-site answers 403 and never calls the handler", async () => {
    const { handler, route } = guarded();
    const res = await route(req({ method: "POST", headers: { "sec-fetch-site": "same-site" } }));
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("CA-065 same-origin and none reach the handler", async () => {
    for (const site of ["same-origin", "none"]) {
      const { handler, route } = guarded();
      const res = await route(req({ method: "POST", headers: { "sec-fetch-site": site } }));
      expect(res.status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it("CA-066 foreign Origin without Sec-Fetch-Site answers 403", async () => {
    const { handler, route } = guarded();
    const res = await route(req({ method: "POST", headers: { origin: "https://evil.test" } }));
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("CA-067 neither header reaches the handler", async () => {
    const { handler, route } = guarded();
    const res = await route(req({ method: "POST" }));
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("RF-010 body rules", () => {
  it("CA-068 text/plain body answers 415 content-type must be application/json", async () => {
    const result = await readJsonBody(
      req({ headers: { "content-type": "text/plain" }, body: '{"a":1}' }),
      MAX,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(415);
    expect(await result.response.json()).toEqual({
      error: "content-type must be application/json",
    });
  });

  it("RF-010 malformed JSON, null, array or scalar answers 400 invalid json", async () => {
    for (const body of ["{nope", "null", "[1]", "5", '"x"']) {
      const result = await readJsonBody(req({ headers: jsonHeaders, body }), MAX);
      expect(result.ok, body).toBe(false);
      if (result.ok) continue;
      expect(result.response.status).toBe(400);
      expect(await result.response.json()).toEqual({ error: "invalid json" });
    }
  });

  it("RF-010 an empty body gives {} and a valid object is returned", async () => {
    const empty = await readJsonBody(req({}), MAX);
    expect(empty).toEqual({ ok: true, body: {} });
    const full = await readJsonBody(req({ headers: jsonHeaders, body: '{"a":1}' }), MAX);
    expect(full).toEqual({ ok: true, body: { a: 1 } });
  });

  it("CA-069 a body over MAX_BODY answers 413 body too large without reading it whole", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(400);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 50) return controller.close();
        controller.enqueue(chunk);
      },
    });
    const result = await readJsonBody(req({ headers: jsonHeaders, body: stream }), MAX);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(413);
    expect(await result.response.json()).toEqual({ error: "body too large" });
    expect(pulled).toBeLessThan(10);
  });

  it("CA-069 a Content-Length over MAX_BODY answers 413 before reading", async () => {
    const request = req({ headers: { ...jsonHeaders, "content-length": String(MAX + 1) } });
    const text = vi.spyOn(request, "text");
    const result = await readJsonBody(request, MAX);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(413);
    expect(text).not.toHaveBeenCalled();
  });

  it("CA-069 withMutation answers 413 through the wrapper and never calls the handler", async () => {
    const { handler, route } = guarded();
    const big = JSON.stringify({ pad: "x".repeat(MAX + 10) });
    const wrapped = withMutation(handler, () => ORIGIN, { maxBody: MAX });
    const res = await wrapped(req({ headers: jsonHeaders, body: big }));
    expect(res.status).toBe(413);
    expect(handler).not.toHaveBeenCalled();
    void route;
  });
});
