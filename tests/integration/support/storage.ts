import { createStorageClient } from "../../../scripts/upload-media.mjs";
import { storageEnv } from "./env";

/** Storage client against the local Supabase (loopback only; fails loudly when the env is missing). */
export function localStorage() {
  const { url, secretKey } = storageEnv();
  return { url, secretKey, storage: createStorageClient({ url, secretKey }) };
}

/** Removes a test bucket with its objects. Absent bucket is fine. */
export async function dropBucket(bucket: string): Promise<void> {
  const { url, secretKey } = storageEnv();
  const headers = { authorization: `Bearer ${secretKey}`, apikey: secretKey };
  const base = `${url}/storage/v1`;
  const emptied = await fetch(`${base}/bucket/${bucket}/empty`, { method: "POST", headers });
  if (emptied.ok) await fetch(`${base}/bucket/${bucket}`, { method: "DELETE", headers });
}

/** Overwrites one object (used to corrupt a stored file on purpose). */
export async function overwrite(
  bucket: string,
  key: string,
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
): Promise<void> {
  const { url, secretKey } = storageEnv();
  const form = new FormData();
  form.append("", new Blob([bytes], { type: contentType }), key.split("/").pop());
  const response = await fetch(`${url}/storage/v1/object/${bucket}/${key}`, {
    method: "PUT",
    headers: { authorization: `Bearer ${secretKey}`, apikey: secretKey },
    body: form,
  });
  if (!response.ok)
    throw new Error(`overwrite ${key}: ${response.status} ${await response.text()}`);
}
