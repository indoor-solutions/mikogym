import type { MediaRead, MediaStore } from "../ports";

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/** In-memory MediaStore for unit tests: single-range semantics like Supabase Storage. Records every read. */
export function makeInMemoryMediaStore(objects: Record<string, Uint8Array>) {
  const reads: { key: string; range: string | null }[] = [];
  const store: MediaStore & { reads: typeof reads } = {
    reads,
    async read(key, range): Promise<MediaRead | null> {
      reads.push({ key, range });
      const object = objects[key];
      if (!object) return null;
      const size = object.length;
      const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
      const inverted =
        match && match[1] !== "" && match[2] !== "" && Number(match[2]) < Number(match[1]);
      if (!match || inverted) {
        return { status: 200, body: streamOf(object), contentLength: size, contentRange: null };
      }
      const [, rawStart, rawEnd] = match;
      let start: number;
      let end: number;
      if (rawStart === "") {
        start = Math.max(0, size - Number(rawEnd));
        end = size - 1;
      } else {
        start = Number(rawStart);
        end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
      }
      if (start >= size || start > end) return { status: 416, size };
      return {
        status: 206,
        body: streamOf(object.subarray(start, end + 1)),
        contentLength: end - start + 1,
        contentRange: `bytes ${start}-${end}/${size}`,
      };
    },
  };
  return store;
}
