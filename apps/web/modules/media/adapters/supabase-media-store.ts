import { StoreUnavailableError } from "../../shared/store-unavailable";
import type { MediaRead, MediaStore } from "../ports";

export type SupabaseMediaDeps = {
  /** Project URL (`SUPABASE_URL`). */
  url: string;
  /** Server-only key (`SUPABASE_SECRET_KEY`); never sent to the browser. */
  secretKey: string;
  bucket: string;
  fetch?: typeof fetch;
  /** Upper bound for Storage to send response headers (default 20 s); the body stream is not bounded by it. */
  timeoutMs?: number;
};

const TIMEOUT_MS = 20_000;

/** Storage reports most failures as HTTP 400 with the real status and reason in the JSON body. */
async function failureOf(
  response: Response,
): Promise<{ status: number; error: string; message: string; code: string }> {
  const raw = await response.text().catch(() => "");
  let body: { statusCode?: unknown; error?: unknown; message?: unknown; code?: unknown } = {};
  try {
    body = JSON.parse(raw);
  } catch {
    /* not JSON */
  }
  return {
    status: Number(body.statusCode ?? response.status),
    error: String(body.error ?? ""),
    message: String(body.message ?? raw.slice(0, 200)),
    code: String(body.code ?? ""),
  };
}

/**
 * Private-bucket reads through Storage's authenticated object endpoint with the server key (the same call supabase-js
 * `download` makes, plus `Range`). A missing object is null; an unreachable or failing (5xx, 429, 408) Storage is a
 * `StoreUnavailableError` (503, CA-082); a refused key or a missing bucket is a configuration error and escapes as a
 * 500, so it is never disguised as "not found".
 */
export function makeSupabaseMediaStore({
  url,
  secretKey,
  bucket,
  fetch: doFetch = fetch,
  timeoutMs = TIMEOUT_MS,
}: SupabaseMediaDeps): MediaStore {
  const base = `${url.replace(/\/+$/, "")}/storage/v1`;
  const auth = { authorization: `Bearer ${secretKey}`, apikey: secretKey };
  const encode = (key: string) => key.split("/").map(encodeURIComponent).join("/");

  async function call(
    endpoint: string,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<Response> {
    // The timer covers only the wait for headers; once they arrive the body streams until it ends or the client
    // goes away (`signal`), so a long clip over a slow link is never cut at 20 s.
    const timeout = new AbortController();
    const timer = setTimeout(
      () => timeout.abort(new DOMException("Storage did not answer in time", "TimeoutError")),
      timeoutMs,
    );
    try {
      return await doFetch(`${base}/${endpoint}`, {
        headers: { ...auth, ...headers },
        signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
      });
    } catch (error) {
      throw new StoreUnavailableError(error);
    } finally {
      clearTimeout(timer);
    }
  }

  async function sizeOf(key: string): Promise<number | null> {
    try {
      const response = await call(`object/info/${bucket}/${encode(key)}`, {});
      if (!response.ok) return null;
      const { size } = (await response.json()) as { size?: unknown };
      return typeof size === "number" ? size : null;
    } catch {
      return null;
    }
  }

  return {
    async read(key, range, signal): Promise<MediaRead | null> {
      const response = await call(
        `object/authenticated/${bucket}/${encode(key)}`,
        range ? { range } : {},
        signal,
      );
      if ((response.status === 200 || response.status === 206) && response.body) {
        const length = Number(response.headers.get("content-length"));
        return {
          status: response.status,
          body: response.body,
          contentLength:
            Number.isFinite(length) && response.headers.has("content-length") ? length : null,
          contentRange: response.headers.get("content-range"),
        };
      }
      const failure = await failureOf(response);
      if (failure.status === 416) return { status: 416, size: await sizeOf(key) };
      // Local Storage answers `code: NoSuchKey` / `error: not_found` for an object and `code: NoSuchBucket` /
      // `error: Bucket not found` for a bucket; any other 404 is unrecognised and stays loud, never "not found".
      if (
        failure.status === 404 &&
        (failure.code === "NoSuchKey" || (failure.error === "not_found" && failure.code === ""))
      ) {
        return null;
      }
      if (failure.status >= 500 || failure.status === 429 || failure.status === 408) {
        throw new StoreUnavailableError(new Error(`storage ${failure.status}: ${failure.message}`));
      }
      throw new Error(
        `Storage refused ${key}: ${failure.status} ${failure.error} ${failure.message}`,
      );
    },
  };
}
