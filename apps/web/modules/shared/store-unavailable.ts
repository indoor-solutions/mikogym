import { json } from "./http-json";

/** The database could not be reached or is refusing work (CA-082). Distinct from "no session" (null) and from bugs. */
export class StoreUnavailableError extends Error {
  constructor(cause: unknown) {
    super("store unavailable", { cause });
    this.name = "StoreUnavailableError";
  }
}

/** Node socket errors and `postgres` connection errors: the server was never reached, or the link died. */
const DRIVER_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "CONNECTION_ENDED",
]);

/**
 * Classification rule (CA-082). An error is an outage ONLY when it carries a known transport code (above) or is a
 * server-side `PostgresError` whose SQLSTATE class says the database is unavailable: 08 (connection exception),
 * 53 (insufficient resources, e.g. too many connections), 57P (operator intervention / shutdown / starting up) or
 * 58 (system error). Everything else (constraint violations, syntax errors, TypeErrors, bugs) is NOT an outage and
 * keeps escaping as a 500, so a programming error is never disguised as "try again later".
 */
export function isStoreUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, name } = error as { code?: unknown; name?: unknown };
  if (typeof code !== "string") return false;
  if (name === "PostgresError") return /^(08|53|57P|58)/.test(code);
  return DRIVER_CODES.has(code);
}

/** Runs one adapter operation, wrapping an outage as `StoreUnavailableError`; any other error passes through. */
export async function guardStore<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isStoreUnavailable(error)) throw new StoreUnavailableError(error);
    throw error;
  }
}

/** 503 `{error}` with `Cache-Control: no-store` (upstream's 503 shape is `{error: '<reason>'}`, server.js:3056). */
export function storeUnavailableResponse(): Response {
  return json({ error: "service unavailable" }, 503);
}

/** Wraps a route handler: a `StoreUnavailableError` becomes the shared 503; every other error escapes unchanged. */
export function withStoreGuard<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof StoreUnavailableError) return storeUnavailableResponse();
      throw error;
    }
  };
}
