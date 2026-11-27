import type { SessionRecord } from "../../session/ports";
import { json } from "../../shared/http-json";
import { withStoreGuard } from "../../shared/store-unavailable";

type Deps = { session: (request: Request) => Promise<SessionRecord | null> };

/**
 * GET /api/account/passkeys (RF-007). mikogym has no passkeys, no password and no second way in, so the answer is
 * constant: Google is the last (only) way in. The delete sheet reads `lastWayIn`/`password` from it
 * (`DeleteAccount.jsx:48`). 401 without a session; a database outage is 503, never 401 (CA-082).
 */
export function makePasskeysHandler({ session }: Deps) {
  return withStoreGuard(async (request: Request): Promise<Response> => {
    if (!(await session(request))) return json({ error: "not signed in" }, 401);
    return json({ passkeys: [], password: false, lastWayIn: true });
  });
}
