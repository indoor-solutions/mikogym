import { readSingleCookie } from "../../session/session-cookie";
import type { CompleteResult, IdentityError, IdentityProvider, VerifiedIdentity } from "../ports";
import { isLoopbackUrl } from "./select-identity-provider";

export const FAKE_IDENTITY_COOKIE = "gym_fake_identity";

type FakeOptions = {
  /** Fixed outcome (integration tests). Without it the e2e identity is read from the loopback cookie. */
  identity?: VerifiedIdentity;
  error?: IdentityError;
};

function hostIsLoopback(request: Request): boolean {
  const host = request.headers.get("host");
  return (host === null || isLoopbackUrl(`http://${host}`)) && isLoopbackUrl(request.url);
}

/** Fake IdP for tests and e2e. Never reachable outside loopback; records every discard. */
export function makeFakeIdentityProvider(
  options: FakeOptions = {},
): IdentityProvider & { discarded: string[] } {
  const discarded: string[] = [];
  return {
    discarded,
    async start({ callbackUrl }) {
      if (!isLoopbackUrl(callbackUrl)) {
        throw new Error("fake identity provider refuses a non-loopback callback (loopback only)");
      }
      const url = new URL(callbackUrl);
      url.searchParams.set("code", "fake");
      return { redirectUrl: url.toString(), setCookies: [] };
    },
    async complete(request, code): Promise<CompleteResult> {
      const fail = (error: IdentityError): CompleteResult => ({ ok: false, error, setCookies: [] });
      if (!hostIsLoopback(request)) return fail({ kind: "provider_error" });
      if (code === null || code === "") return fail({ kind: "missing_code" });
      if (options.error) return fail(options.error);
      if (options.identity) return { ok: true, identity: options.identity, setCookies: [] };
      const raw = readSingleCookie(request.headers.get("cookie"), FAKE_IDENTITY_COOKIE);
      if (code !== "fake" || !raw) return fail({ kind: "exchange_failed" });
      try {
        const parsed = JSON.parse(decodeURIComponent(raw)) as VerifiedIdentity;
        if (typeof parsed.email !== "string" || typeof parsed.subject !== "string") {
          return fail({ kind: "exchange_failed" });
        }
        return { ok: true, identity: parsed, setCookies: [] };
      } catch {
        return fail({ kind: "exchange_failed" });
      }
    },
    async discard({ providerUserId }) {
      discarded.push(providerUserId);
    },
  };
}
