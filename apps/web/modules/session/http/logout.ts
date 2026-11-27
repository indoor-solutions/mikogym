import { json } from "../../shared/http-json";
import { withMutation } from "../../shared/route";
import { withStoreGuard } from "../../shared/store-unavailable";
import type { SessionRecord, SessionStore } from "../ports";
import { readSingleCookie, serializeClearCookies, sessionCookieName } from "../session-cookie";
import { hashToken } from "../session-token";

type Deps = { store: SessionStore; origin: string };

function cleared(origin: string): Response {
  const response = json({ ok: true });
  for (const cookie of serializeClearCookies(origin)) response.headers.append("set-cookie", cookie);
  return response;
}

/** POST /api/logout (RF-002): idempotent, always clears both cookie names. */
export function makeLogoutHandler({ store, origin }: Deps) {
  return withMutation(
    withStoreGuard(async (request) => {
      const token = readSingleCookie(request.headers.get("cookie"), sessionCookieName(origin));
      if (token) await store.revoke(hashToken(token));
      return cleared(origin);
    }),
    () => origin,
  );
}

/** POST /api/logout/all (RF-002): revokes every session of the caller's own profile; 401 without a session. */
export function makeLogoutAllHandler({
  store,
  session,
  origin,
}: Deps & { session: (request: Request) => Promise<SessionRecord | null> }) {
  return withMutation(
    withStoreGuard(async (request) => {
      const current = await session(request);
      if (!current) return json({ error: "not signed in" }, 401);
      await store.revokeAllForProfile(current.profileId);
      return cleared(origin);
    }),
    () => origin,
  );
}
