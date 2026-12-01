import { json } from "../../shared/http-json";
import { withStoreGuard } from "../../shared/store-unavailable";
import type { SessionRecord } from "../../session/ports";
import type { MediaKind, MediaStore } from "../ports";

export type MediaDeps = {
  session: (request: Request) => Promise<SessionRecord | null>;
  store: MediaStore;
};

const NAME = /^\d{4,5}\.(webp|mp4)$/;
const KINDS: Record<MediaKind, { extension: string; contentType: string }> = {
  still: { extension: ".webp", contentType: "image/webp" },
  clip: { extension: ".mp4", contentType: "video/mp4" },
};
/** One `bytes=a-b`, `bytes=a-` or `bytes=-n`. Anything else (multi-range, other units, empty) is ignored: full 200. */
const SINGLE_RANGE = /^bytes=(\d+-\d*|-\d+)$/;

/** RFC 9110 14.1.2: `last < first` is syntactically invalid, so the Range is ignored (full 200), never a 416. */
function isInvertedRange(header: string): boolean {
  const match = /^bytes=(\d+)-(\d+)$/.exec(header);
  return match !== null && Number(match[2]) < Number(match[1]);
}

const CACHE_CONTROL = "private, max-age=2592000, immutable";

const notFound = () =>
  new Response(null, { status: 404, headers: { "cache-control": "no-store" } });

function isKind(value: string): value is MediaKind {
  return Object.hasOwn(KINDS, value);
}

/**
 * GET /exercise-media/<kind>/<name> (RF-009, PD-03 amended): a same-origin proxy over the private bucket. The name is
 * checked before anything else, then the session (401 reveals nothing about existence), then Storage. The object is
 * streamed unmodified; a single `Range` goes through to Storage so iOS Safari can play `<video>`.
 */
export function makeMediaHandler({ session, store }: MediaDeps) {
  // A Storage or database outage is a 503 (CA-082), never a 404 or a 401 that would make the SPA drop its cache.
  return withStoreGuard(
    async (request: Request, params: { kind: string; name: string }): Promise<Response> => {
      const { kind, name } = params;
      if (!isKind(kind) || !NAME.test(name) || !name.endsWith(KINDS[kind].extension)) {
        return notFound();
      }
      if ((await session(request)) === null) return json({ error: "not signed in" }, 401);

      const header = request.headers.get("range")?.trim() ?? "";
      const range = SINGLE_RANGE.test(header) && !isInvertedRange(header) ? header : null;
      const found = await store.read(`${kind}/${name}`, range, request.signal);
      if (!found) return notFound();

      const headers: Record<string, string> = {
        "content-type": KINDS[kind].contentType,
        "cache-control": CACHE_CONTROL,
        "cross-origin-resource-policy": "same-origin",
        "accept-ranges": "bytes",
      };
      if (found.status === 416) {
        if (found.size !== null) headers["content-range"] = `bytes */${found.size}`;
        headers["cache-control"] = "no-store";
        return new Response(null, { status: 416, headers });
      }
      if (found.contentLength !== null) headers["content-length"] = String(found.contentLength);
      if (found.status === 206 && found.contentRange) headers["content-range"] = found.contentRange;
      return new Response(found.body, { status: found.status, headers });
    },
  );
}
