import { json } from "./http-json";

/** Request body cap: 4,000,000 bytes (RNF-002/RNF-008, D3); Vercel refuses above 4.5 MB. */
export const MAX_BODY = 4_000_000;

export type JsonBody = Record<string, unknown>;
export type ReadResult = { ok: true; body: JsonBody } | { ok: false; response: Response };

const fail = (status: number, error: string): ReadResult => ({
  ok: false,
  response: json({ error }, status),
});

/**
 * Reads a JSON object body under a byte cap (upstream api/server.js:995-1025): `Content-Length` is checked at the
 * door, then the stream is counted and cancelled past the cap. Empty body gives `{}`.
 */
export async function readJsonBody(
  request: Request,
  maxBody: number = MAX_BODY,
): Promise<ReadResult> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBody) return fail(413, "body too large");

  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel().catch(() => undefined);
        return fail(413, "body too large");
      }
      chunks.push(value);
    }
  }
  if (size === 0) return { ok: true, body: {} };

  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return fail(415, "content-type must be application/json");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return fail(400, "invalid json");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return fail(400, "invalid json");
  return { ok: true, body: parsed as JsonBody };
}
