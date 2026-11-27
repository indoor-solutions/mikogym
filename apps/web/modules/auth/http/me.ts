import { json } from "../../shared/http-json";
import { withStoreGuard } from "../../shared/store-unavailable";
import type { SessionRecord } from "../../session/ports";
import type { ProfileDirectory } from "../ports";

export type MeDeps = {
  session: (request: Request) => Promise<SessionRecord | null>;
  profiles: Pick<ProfileDirectory, "findById">;
};

/** GET /api/me (RF-004): `401 {error:'not signed in'}` or the caller's own profile only (contract section 2). */
export function makeMeHandler({ session, profiles }: MeDeps) {
  return withStoreGuard(async (request: Request): Promise<Response> => {
    const current = await session(request);
    const profile = current ? await profiles.findById(current.profileId) : null;
    if (!profile) return json({ error: "not signed in" }, 401);
    return json({ user: { id: profile.id, name: profile.name, admin: false, oidc: true } });
  });
}
