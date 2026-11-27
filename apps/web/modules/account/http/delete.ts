import type { IdentityProvider, ProfileDirectory } from "../../auth/ports";
import type { SessionRecord } from "../../session/ports";
import {
  readSingleCookie,
  serializeClearCookies,
  sessionCookieName,
} from "../../session/session-cookie";
import { hashToken } from "../../session/session-token";
import { json } from "../../shared/http-json";
import { withMutation } from "../../shared/route";
import { storeUnavailableResponse, withStoreGuard } from "../../shared/store-unavailable";
import {
  deleteAccount,
  doorRefusal,
  IdentityUnavailableError,
} from "../application/delete-account";
import type { AccountRepository } from "../ports";

export type DeleteAccountDeps = {
  session: (request: Request) => Promise<SessionRecord | null>;
  profiles: Pick<ProfileDirectory, "findById">;
  repo: AccountRepository;
  identity: Pick<IdentityProvider, "discard">;
  origin: string;
  now: () => Date;
};

const notSignedIn = () => json({ error: "not signed in" }, 401);

/**
 * POST /api/account/delete (RF-006). Checks in SRS order: session (401), typed name (400), provider reauth <= 5 min
 * (403), then the atomic claim (RF-006 fail closed): a refusal or a failure writes nothing.
 */
export function makeDeleteAccountHandler(deps: DeleteAccountDeps) {
  return withMutation(
    withStoreGuard(async (request, body) => {
      const current = await deps.session(request);
      const profile = current ? await deps.profiles.findById(current.profileId) : null;
      const token = readSingleCookie(request.headers.get("cookie"), sessionCookieName(deps.origin));
      if (!current || !profile || !token) return notSignedIn();

      const refusal = doorRefusal({
        profileName: profile.name,
        providerAuthAt: current.providerAuthAt,
        body,
        now: deps.now(),
      });
      if (refusal === "confirm-name") {
        return json({ error: "type the account name to confirm", code: "confirm-name" }, 400);
      }
      if (refusal === "reauth-required") return reauthRequired();

      let outcome;
      try {
        outcome = await deleteAccount(deps, {
          profileId: profile.id,
          sessionTokenHash: hashToken(token),
        });
      } catch (error) {
        if (error instanceof IdentityUnavailableError) return storeUnavailableResponse();
        throw error;
      }
      if (!outcome.ok) return outcome.reason === "gone" ? notSignedIn() : reauthRequired();

      const response = json({ ok: true });
      for (const cookie of serializeClearCookies(deps.origin)) {
        response.headers.append("set-cookie", cookie);
      }
      return response;
    }),
    () => deps.origin,
  );
}

function reauthRequired(): Response {
  return json({ error: "sign in with your provider again first", code: "reauth-required" }, 403);
}
