export const BUCKET: string;
export const MEDIA_NAME: RegExp;

export type MediaEntry = {
  kind: "still" | "clip";
  name: string;
  key: string;
  path: string;
  size: number;
  sha256: string;
  contentType: "image/webp" | "video/mp4";
};

export type MediaStorage = {
  ensureBucket(name: string, options: { isPublic: boolean; mimeTypes: string[] }): Promise<void>;
  stat(bucket: string, key: string): Promise<{ size: number; sha256: string | null } | null>;
  put(
    bucket: string,
    key: string,
    bytes: Uint8Array,
    meta: { contentType: string; sha256: string; cacheControl: number },
  ): Promise<void>;
  list(bucket: string, prefix: string): Promise<string[]>;
  get(bucket: string, key: string): Promise<Uint8Array>;
};

export type Verdict = {
  ok: boolean;
  counts: { still: number; clip: number };
  errors: string[];
};

export function planMedia(dir: string): Promise<MediaEntry[]>;
export function uploadMedia(options: {
  dir: string;
  storage: MediaStorage;
  bucket?: string;
  concurrency?: number;
  log?: (line: string) => void;
}): Promise<Verdict & { uploaded: number; skipped: number }>;
export function verifyBucket(options: {
  plan: MediaEntry[];
  storage: MediaStorage;
  bucket?: string;
  concurrency?: number;
}): Promise<Verdict>;
export function resolveTarget(
  env: Record<string, string | undefined>,
  argv: string[],
): { url: string; secretKey: string; hosted: boolean };
export function createStorageClient(options: {
  url: string;
  secretKey: string;
  fetch?: typeof fetch;
}): MediaStorage;
