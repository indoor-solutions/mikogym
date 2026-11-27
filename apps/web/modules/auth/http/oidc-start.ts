import { createHash, randomBytes } from "node:crypto";
import { normalizeClientAddress } from "@mikogym/domain";
import { json } from "@/modules/shared/http-json";
import type { SessionRecord } from "@/modules/session/ports";
import { FLOW_TTL_SECONDS, serializeFlowCookie } from "../flow-cookie";
import type { FlowMode, FlowStore, IdentityProvider } from "../ports";
import { landing, redirect } from "./shared";

export type OidcStartDeps = {
  identity: IdentityProvider;
  flows: FlowStore;
  origin: string;
  /** On Vercel only `x-vercel-forwarded-for` is trusted (Vercel overwrites the others; a client cannot forge it). */
  onVercel: boolean;
  /** The caller's session, or null (needed for reauth). */
  session: (request: Request) => Promise<SessionRecord | null>;
};

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest();
const random = () => randomBytes(32).toString("base64url");

/** The address the throttle counts. Off Vercel (loopback dev/CI only) the last `x-forwarded-for` entry. */
export function clientAddress(headers: Headers, onVercel: boolean): string {
  if (onVercel) return (headers.get("x-vercel-forwarded-for") ?? "").split(",")[0]!.trim();
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops[hops.length - 1] ?? "";
}

/** GET /api/oidc/start?mode=web|reauth (RF-001). Every failure is a redirect the SPA words, never a 5xx. */
export function makeOidcStartHandler(deps: OidcStartDeps) {
  return async (request: Request): Promise<Response> => {
    // An absent mode is a web sign-in: the SPA calls /api/oidc/start bare (upstream routes.js:139).
    const mode = new URL(request.url).searchParams.get("mode") ?? "web";
    if (mode !== "web" && mode !== "reauth") return json({ error: "unknown mode" }, 400);
    const fail = (code: string) => redirect(landing(deps.origin, `oidc-error=${code}`, mode));

    let profileId: string | null = null;
    if (mode === "reauth") {
      const session = await deps.session(request).catch(() => null);
      if (!session) return fail("link-expired");
      profileId = session.profileId;
    }

    const state = random();
    const binding = random();
    const clientHash = sha256(
      normalizeClientAddress(clientAddress(request.headers, deps.onVercel)),
    );
    try {
      const claimed = await deps.flows.start({
        stateHash: sha256(state),
        bindingHash: sha256(binding),
        clientHash,
        mode: mode satisfies FlowMode,
        profileId,
        expiresAt: new Date(Date.now() + FLOW_TTL_SECONDS * 1000),
      });
      if (!claimed.ok) return fail("throttled");
    } catch {
      return fail("provider");
    }

    try {
      const callbackUrl = `${deps.origin}/api/oidc/callback?state=${state}`;
      const provider = await deps.identity.start({
        callbackUrl,
        ...(mode === "reauth" ? { prompt: "select_account" as const } : {}),
      });
      return redirect(provider.redirectUrl, [
        serializeFlowCookie(deps.origin, binding),
        ...provider.setCookies,
      ]);
    } catch {
      return fail("provider");
    }
  };
}
