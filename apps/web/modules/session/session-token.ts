import { createHash, randomBytes } from "node:crypto";

/** Opaque session token: 32 random bytes, base64url. Only its SHA-256 hash is ever stored (RNF-006). */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}
