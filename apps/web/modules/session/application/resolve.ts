import type { AllowList } from "@mikogym/domain";
import { readSingleCookie, sessionCookieName } from "../session-cookie";
import { hashToken } from "../session-token";
import type { SessionRecord, SessionStore } from "../ports";

export type ResolveDeps = { store: SessionStore; origin: string; allowList: AllowList };

/** Per-request session: reads the origin's cookie, hashes it, asks the store (no cache). Never throws on bad input. */
export async function resolveSession(
  { store, origin, allowList }: ResolveDeps,
  cookieHeader: string | null,
): Promise<SessionRecord | null> {
  const token = readSingleCookie(cookieHeader, sessionCookieName(origin));
  if (!token) return null;
  return store.resolve(hashToken(token), allowList);
}
