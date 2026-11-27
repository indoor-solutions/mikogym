import { randomBytes } from "node:crypto";

/** A syntactically valid profile id (16 characters of [A-Za-z0-9_-]), random per call. */
export function newProfileId(): string {
  return randomBytes(12).toString("base64url");
}
