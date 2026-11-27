export const SESSION_MAX_AGE_SECONDS = 7_776_000; // 90 days (CA-010)

const HOST_NAME = "__Host-gymsid";
const PLAIN_NAME = "gymsid";

export function isHttpsOrigin(origin: string): boolean {
  return new URL(origin).protocol === "https:";
}

/** `__Host-gymsid` on https (CA-010), `gymsid` on an http loopback ORIGIN (CA-016). */
export function sessionCookieName(origin: string): string {
  return isHttpsOrigin(origin) ? HOST_NAME : PLAIN_NAME;
}

function attributes(origin: string, maxAge: number): string {
  const parts = ["Path=/", `Max-Age=${maxAge}`, "HttpOnly", "SameSite=Lax"];
  if (isHttpsOrigin(origin)) parts.push("Secure");
  return parts.join("; ");
}

export function serializeSessionCookie(origin: string, token: string): string {
  return `${sessionCookieName(origin)}=${token}; ${attributes(origin, SESSION_MAX_AGE_SECONDS)}`;
}

/** Expires both cookie names with the origin's attributes, so a stale cookie of either flavour goes away. */
export function serializeClearCookies(origin: string): string[] {
  return [HOST_NAME, PLAIN_NAME].map((name) => `${name}=; ${attributes(origin, 0)}`);
}

/**
 * One cookie by exact name. Two different values under the same name are ambiguous, so they read as absent
 * (upstream api/server.js:743-760, CA-015).
 */
export function readSingleCookie(
  header: string | null | undefined,
  name: string,
): string | undefined {
  if (!header) return undefined;
  const values = new Set<string>();
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) values.add(part.slice(index + 1).trim());
  }
  return values.size === 1 ? [...values][0] : undefined;
}
