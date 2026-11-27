import { createHash, randomBytes } from "node:crypto";
import { admits, type AllowList } from "@mikogym/domain";
import type { SessionRecord } from "../../session/ports";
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
  VerifiedIdentity,
} from "../ports";
import { landing, redirect } from "./shared";

export type OidcCallbackDeps = {
  identity: IdentityProvider;
  flows: FlowStore;
  profiles: ProfileDirectory;
  origin: string;
  allowList: AllowList;
  /**
   * The browser's current session, resolved against the same allow-list (CA-077). Reauth needs it; without it a
   * reauth flow is always refused as `link-expired` (fail closed).
   */
  session?: (request: Request) => Promise<SessionRecord | null>;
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

  /** Discards the provider user only when no profile references it (a successful reauth never discards). */
  const discardUnreferenced = async (providerUserId: string) => {
    const referenced = await deps.profiles.hasProfileForAuthUser(providerUserId).catch(() => true);
    if (!referenced) await safeDiscard(providerUserId);
  };

  /**
   * Reauth callback (RF-006, upstream routes.js:218-232). Same order as upstream: the browser must still hold a valid
   * session of the flow's profile (CA-077), the subject must be that profile's (CA-045), the FRESH identity must be
   * admitted (CA-087), then one transaction swaps the session. Every refusal mints nothing.
   */
  async function reauth(
    request: Request,
    flowProfileId: string | null,
    identity: VerifiedIdentity,
    providerCookies: string[],
    fail: (code: string, extra?: string[]) => Response,
  ): Promise<Response> {
    const refuse = async (code: string) => {
      await discardUnreferenced(identity.providerUserId);
      return fail(code, providerCookies);
    };
    let current: SessionRecord | null;
    try {
      current = deps.session ? await deps.session(request) : null;
    } catch {
      return refuse("provider");
    }
    if (!current || !flowProfileId || current.profileId !== flowProfileId) {
      return refuse("link-expired");
    }
    try {
      if ((await deps.profiles.profileIdOfSubject(identity.subject)) !== flowProfileId) {
        return await refuse("wrong-account");
      }
      if (!admits(identity, deps.allowList)) {
        // A refused identity ends every session of that Google subject, so a later re-add revives nothing (CA-090).
        await deps.profiles.revokeSessionsOfSubject(identity.subject);
        return await refuse("group");
      }
    } catch {
      return refuse("provider");
    }

    const token = generateToken();
    const held = readSingleCookie(request.headers.get("cookie"), sessionCookieName(deps.origin));
    let claimed: boolean;
    try {
      claimed = await deps.profiles.reauth({
        profileId: flowProfileId,
        identity,
        sessionTokenHash: hashToken(token),
        sessionExpiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
        providerAuthAt: new Date(),
        revokeTokenHash: held ? hashToken(held) : null,
      });
    } catch {
      return refuse("provider");
    }
    if (!claimed) return refuse("link-expired");
    return redirect(landing(deps.origin, "oidc=confirmed", "reauth"), [
      serializeSessionCookie(deps.origin, token),
      serializeClearFlowCookie(deps.origin),
      ...providerCookies,
    ]);
  }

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
    if (flow.mode === "reauth")
      return reauth(request, flow.profileId, identity, result.setCookies, fail);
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
