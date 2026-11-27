import { json } from "../../shared/http-json";
import type { SessionRecord } from "../../session/ports";

export type ConfigDeps = { session: (request: Request) => Promise<SessionRecord | null> };

/**
 * GET /api/config (RF-003). The shape the unchanged SPA reads at boot: Google-only login, no guest mode, and none of
 * the keys that switch on features mikogym does not have (contract section 2).
 */
export function makeConfigHandler({ session }: ConfigDeps) {
  return async (request: Request): Promise<Response> => {
    const current = await session(request).catch(() => null);
    return json({
      allow_guest: false,
      signed_in: current !== null,
      oidc: { label: "Google", only: true },
      default_lang: "es",
    });
  };
}
