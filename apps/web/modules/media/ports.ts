export type MediaKind = "still" | "clip";

/** What Storage answered for one object. A missing object is `null`, never a variant. */
export type MediaRead =
  | {
      status: 200 | 206;
      body: ReadableStream<Uint8Array>;
      /** Length of `body` in bytes (the slice length for a 206). */
      contentLength: number | null;
      /** `bytes first-last/size`, present for a 206. */
      contentRange: string | null;
    }
  | {
      status: 416;
      /** Full object size for `Content-Range: bytes *\/size`, when known. */
      size: number | null;
    };

export interface MediaStore {
  /**
   * `key` is `still/<name>.webp` or `clip/<name>.mp4`; `range` is a single `bytes=a-b` header value or null. A storage
   * outage throws `StoreUnavailableError` (CA-082). `signal` is the client request's abort signal: a
   * disconnected client cancels the Storage call.
   */
  read(key: string, range: string | null, signal?: AbortSignal): Promise<MediaRead | null>;
}
