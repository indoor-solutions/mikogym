import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isHttpsOrigin } from "../../session/session-cookie";
import { readSingleCookie } from "../../session/session-cookie";
import type { CompleteResult, IdentityError, IdentityProvider } from "../ports";

/** Scopes asked of Google (ADR 0004). */
export const GOOGLE_SCOPES = "openid email profile";

const STORAGE_KEY = "gym-auth";
const VERIFIER_KEY = `${STORAGE_KEY}-code-verifier`;
const PKCE_TTL_SECONDS = 600;

export type AuthStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type SupabaseGoogleDeps = {
  /** A per-call Supabase client that keeps its PKCE state in `storage`. */
  createClient: (storage: AuthStorage) => SupabaseClient;
  /** Server-only client with the secret key, used only to delete discarded auth users. */
  admin: SupabaseClient;
  /** Upper bound for the admin delete call (default 5 s): it runs inside the account-delete transaction. */
  discardTimeoutMs?: number;
};

const DISCARD_TIMEOUT_MS = 5000;

const pkceCookieName = (secure: boolean) => (secure ? "__Host-gympkce" : "gympkce");

function pkceCookie(secure: boolean, value: string, maxAge: number): string {
  return `${pkceCookieName(secure)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax`;
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: AuthStorage = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    removeItem: async (key) => void data.delete(key),
  };
  return { storage, data };
}

function isPkceFailure(error: { name?: string; message?: string; code?: string }): boolean {
  return (
    error.name === "AuthPKCECodeVerifierMissingError" ||
    error.code === "bad_code_verifier" ||
    /code verifier|code challenge|pkce/i.test(error.message ?? "")
  );
}

/**
 * Google through Supabase Auth, used only for the code exchange (ADR 0004). Identity claims come from the `google`
 * identity's `identity_data`, never from `user_metadata`; a missing or non-true `email_verified` means unverified.
 * `complete()` never throws. The PKCE verifier travels in an HttpOnly cookie, never in a URL.
 */
export function makeSupabaseGoogleIdentity(deps: SupabaseGoogleDeps): IdentityProvider {
  return {
    async start({ callbackUrl, prompt }) {
      const { storage, data } = memoryStorage();
      const client = deps.createClient(storage);
      const { data: out, error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl,
          scopes: GOOGLE_SCOPES,
          skipBrowserRedirect: true,
          ...(prompt ? { queryParams: { prompt } } : {}),
        },
      });
      const verifier = data.get(VERIFIER_KEY);
      if (error || !out?.url || !verifier) {
        throw new Error(`Could not start the Google sign-in: ${error?.message ?? "no url"}`);
      }
      const secure = isHttpsOrigin(callbackUrl);
      return {
        redirectUrl: out.url,
        setCookies: [pkceCookie(secure, encodeURIComponent(verifier), PKCE_TTL_SECONDS)],
      };
    },

    async complete(request, code): Promise<CompleteResult> {
      const header = request.headers.get("cookie");
      const clearing = [true, false].map((secure) => pkceCookie(secure, "", 0));
      const fail = (error: IdentityError): CompleteResult => ({
        ok: false,
        error,
        setCookies: clearing,
      });

      if (!code) return fail({ kind: "missing_code" });
      const raw = readSingleCookie(header, "__Host-gympkce") ?? readSingleCookie(header, "gympkce");
      if (!raw) return fail({ kind: "pkce_missing" });

      try {
        const verifier = decodeURIComponent(raw);
        const { storage } = memoryStorage({ [VERIFIER_KEY]: verifier });
        const client = deps.createClient(storage);
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error || !data?.user) {
          return fail({ kind: isPkceFailure(error ?? {}) ? "pkce_missing" : "exchange_failed" });
        }
        const user = data.user;
        // The Supabase session is never used: sign it out right away (best effort).
        await client.auth.signOut().catch(() => undefined);

        const google = user.identities?.find((identity) => identity.provider === "google");
        if (!google) return fail({ kind: "non_google", providerUserId: user.id });
        const claims = (google.identity_data ?? {}) as Record<string, unknown>;
        const email = claims.email;
        const subject = claims.sub ?? google.id;
        if (
          typeof email !== "string" ||
          email.trim() === "" ||
          typeof subject !== "string" ||
          !subject
        ) {
          return fail({ kind: "provider_error", providerUserId: user.id });
        }
        return {
          ok: true,
          identity: {
            providerUserId: user.id,
            subject,
            email,
            emailVerified: claims.email_verified === true,
            claims: {
              name: claims.full_name ?? claims.name,
              preferred_username: claims.preferred_username,
              nickname: claims.nickname,
              email,
            },
          },
          setCookies: clearing,
        };
      } catch {
        return fail({ kind: "exchange_failed" });
      }
    },

    /**
     * Deletes the Supabase user. Only a 404 whose code is `user_not_found` (already gone) is success, so a retry after a
     * partial failure converges (A-09); every other answer, a call that never got one, and a call slower than the
     * timeout, throws.
     */
    async discard({ providerUserId }) {
      const timeoutMs = deps.discardTimeoutMs ?? DISCARD_TIMEOUT_MS;
      let error: { status?: number; code?: string; message?: string } | null;
      try {
        const timeout = AbortSignal.timeout(timeoutMs);
        const expired = new Promise<never>((_, reject) => {
          timeout.addEventListener("abort", () =>
            reject(new Error(`timed out after ${timeoutMs} ms`)),
          );
        });
        ({ error } = await Promise.race([
          deps.admin.auth.admin.deleteUser(providerUserId),
          expired,
        ]));
      } catch (thrown) {
        throw new Error(
          `Could not discard the provider user: ${thrown instanceof Error ? thrown.message : "unreachable"}`,
        );
      }
      if (error && !(error.status === 404 && error.code === "user_not_found")) {
        throw new Error(`Could not discard the provider user: ${error.message}`);
      }
    },
  };
}

/** Real wiring: the PKCE flow, no session persisted outside the per-call memory storage. */
export function createSupabaseGoogleIdentity(env: {
  url: string;
  publishableKey: string;
  secretKey: string;
}): IdentityProvider {
  return makeSupabaseGoogleIdentity({
    createClient: (storage) =>
      createClient(env.url, env.publishableKey, {
        auth: {
          flowType: "pkce",
          storage,
          storageKey: STORAGE_KEY,
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }),
    admin: createClient(env.url, env.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      // The socket is cut too, not just the wait (the delete runs inside a row-locking transaction).
      global: {
        fetch: (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(DISCARD_TIMEOUT_MS) }),
      },
    }),
  });
}
