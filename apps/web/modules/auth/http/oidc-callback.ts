import { createHash, randomBytes } from "node:crypto";
import { admits, type AllowList } from "@mikogym/domain";
import {
  readSingleCookie,
  SESSION_MAX_AGE_SECONDS,
  serializeSessionCookie,
  sessionCookieName,
} from "../../session/session-cookie";
import { hashToken, generateToken } from "../../session/session-token";
import { flowCookieName, serializeClearFlowCookie } from "../flow-cookie";
import type {
  CompleteResult,
  FlowMode,
  FlowStore,
  IdentityProvider,
  ProfileDirectory,
} from "../ports";
import { landing, redirect } from "./shared";

export type OidcCallbackDeps = {
  identity: IdentityProvider;
  flows: FlowStore;
  profiles: ProfileDirectory;
  origin: string;
  allowList: AllowList;
};

const sha256 = (value: string) => createHash("sha256").update(value).digest();
const newProfileId = () => randomBytes(12).toString("base64url"); // 16 url-safe characters
const suffix = () => randomBytes(3).toString("hex");

/**
 * GET /api/oidc/callback, web mode (RF-001). Order matters (upstream routes.js:186-213): the flow is claimed FIRST,
 * so an unauthenticated forged callback never reaches the provider `error` branch. Every failure is a redirect the SPA
 * words; nothing before the final transaction mutates, and a failure of it sets no cookie.
 */
export function makeOidcCallbackHandler(deps: OidcCallbackDeps) {
  const safeDiscard = async (providerUserId: string | undefined) => {
    if (!providerUserId) return;
    try {
      await deps.identity.discard({ providerUserId });
    } catch {
      // best effort: the refusal already stands
    }
  };

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const header = request.headers.get("cookie");
    const clearFlow = serializeClearFlowCookie(deps.origin);
    let mode: FlowMode | null = null;
    const fail = (code: string, extra: string[] = []) =>
      redirect(landing(deps.origin, `oidc-error=${code}`, mode), [clearFlow, ...extra]);

    const state = url.searchParams.get("state");
    const binding = readSingleCookie(header, flowCookieName(deps.origin));
    if (!state || !binding) return fail("state");

    let flow;
    try {
      flow = await deps.flows.claim(sha256(state), sha256(binding));
    } catch {
      return fail("provider");
    }
    if (!flow) return fail("state");
    mode = flow.mode;
    // Reauth has its own callback (T2.1); until then a reauth flow is refused, never treated as a sign-in.
    if (mode === "reauth") return fail("link-expired");

    const providerError = url.searchParams.get("error");
    if (providerError) return fail(providerError === "access_denied" ? "cancelled" : "provider");

    const code = url.searchParams.get("code");
    if (!code || code.length > 4096) return fail("provider");
    const result: CompleteResult = await deps.identity
      .complete(request, code)
      .catch((): CompleteResult => ({
        ok: false,
        error: { kind: "exchange_failed" },
        setCookies: [],
      }));
    if (!result.ok) {
      await safeDiscard(result.error.providerUserId);
      const kind = result.error.kind;
      return fail(
        kind === "pkce_missing" ? "state" : kind === "exchange_failed" ? "token" : "provider",
        result.setCookies,
      );
    }

    const { identity } = result;
    if (!admits(identity, deps.allowList)) {
      try {
        await deps.profiles.revokeSessionsOfSubject(identity.subject);
      } catch {
        await safeDiscard(identity.providerUserId);
        return fail("provider", result.setCookies);
      }
      await safeDiscard(identity.providerUserId);
      return fail("group", result.setCookies);
    }

    const token = generateToken();
    const previous = readSingleCookie(header, sessionCookieName(deps.origin));
    try {
      await deps.profiles.signIn({
        identity,
        sessionTokenHash: hashToken(token),
        sessionExpiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
        providerAuthAt: new Date(),
        revokeTokenHash: previous ? hashToken(previous) : null,
        newProfileId,
        suffix,
      });
    } catch {
      // Discard the provider user only when no profile references it (a returning user keeps theirs).
      const referenced = await deps.profiles
        .hasProfileForAuthUser(identity.providerUserId)
        .catch(() => true);
      if (!referenced) await safeDiscard(identity.providerUserId);
      return fail("provider", result.setCookies);
    }
    return redirect(landing(deps.origin, "oidc=signed-in"), [
      serializeSessionCookie(deps.origin, token),
      clearFlow,
      ...result.setCookies,
    ]);
  };
}
