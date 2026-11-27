import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createSupabaseGoogleIdentity,
  makeSupabaseGoogleIdentity,
  type AuthStorage,
} from "./supabase-google-identity";

const callbackUrl = "http://127.0.0.1:3003/api/oidc/callback?state=STATE1";

// Real supabase-js: building the authorize URL needs no network (skipBrowserRedirect).
const real = createSupabaseGoogleIdentity({
  url: "http://127.0.0.1:55621",
  publishableKey: "pk-test",
  secretKey: "sk-test",
});

describe("RF-001 Supabase adapter", () => {
  it("CA-008 start builds the Supabase authorize URL with S256 (case-insensitive), carries redirect_to and keeps the verifier in a cookie", async () => {
    const { redirectUrl, setCookies } = await real.start({ callbackUrl });
    const url = new URL(redirectUrl);
    expect(url.pathname).toBe("/auth/v1/authorize");
    expect(url.searchParams.get("provider")).toBe("google");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_challenge_method")?.toLowerCase()).toBe("s256");
    expect(url.searchParams.get("redirect_to")).toBe(callbackUrl);
    expect(url.searchParams.get("scopes")).toBe("openid email profile");
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toMatch(/^gympkce=[^;]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax$/);
    // the verifier never leaves in the URL
    expect(redirectUrl).not.toContain(
      decodeURIComponent(setCookies[0]!.split(";")[0]!.split("=")[1]!),
    );
  });

  it("RF-001 forwards prompt=select_account only for reauth, and never prompt=login", async () => {
    const web = new URL((await real.start({ callbackUrl })).redirectUrl);
    expect(web.searchParams.has("prompt")).toBe(false);
    const reauth = new URL(
      (await real.start({ callbackUrl, prompt: "select_account" })).redirectUrl,
    );
    expect(reauth.searchParams.get("prompt")).toBe("select_account");
    expect(reauth.toString()).not.toContain("prompt=login");
  });

  it("CA-008 each start has a fresh code_challenge", async () => {
    const a = new URL((await real.start({ callbackUrl })).redirectUrl);
    const b = new URL((await real.start({ callbackUrl })).redirectUrl);
    expect(a.searchParams.get("code_challenge")).not.toBe(b.searchParams.get("code_challenge"));
  });

  it("CA-008 uses __Host-gympkce with Secure on an https callback", async () => {
    const { setCookies } = await real.start({
      callbackUrl: "https://mikogym.example.test/api/oidc/callback?state=S",
    });
    expect(setCookies[0]).toMatch(
      /^__Host-gympkce=.+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/,
    );
  });
});

type Exchange = (code: string) => Promise<{ data: unknown; error: unknown }>;

function stubbed(exchange: Exchange, seen: { verifier?: string | null; signedOut?: boolean } = {}) {
  const deleted: string[] = [];
  const provider = makeSupabaseGoogleIdentity({
    createClient: (storage: AuthStorage) =>
      ({
        auth: {
          exchangeCodeForSession: async (code: string) => {
            seen.verifier = await storage.getItem("gym-auth-code-verifier");
            return exchange(code);
          },
          signOut: async () => {
            seen.signedOut = true;
            return { error: null };
          },
        },
      }) as unknown as SupabaseClient,
    admin: {
      auth: {
        admin: {
          deleteUser: async (id: string) => {
            deleted.push(id);
            return { error: null };
          },
        },
      },
    } as unknown as SupabaseClient,
  });
  return { provider, deleted };
}

const request = (cookie: string) =>
  new Request("http://127.0.0.1:3003/api/oidc/callback?state=S&code=C", { headers: { cookie } });

const googleUser = {
  id: "auth-user-1",
  user_metadata: { email: "spoof@evil.test", email_verified: true, sub: "spoofed", name: "Spoof" },
  identities: [
    {
      provider: "google",
      id: "ignored-provider-id",
      identity_data: {
        sub: "google-sub-1",
        email: "Ana@Example.test",
        email_verified: true,
        name: "Ana",
        preferred_username: "ana1",
      },
    },
  ],
};

describe("RF-001 Supabase adapter complete", () => {
  it("RF-001 reads e-mail, email_verified and sub from the google identity_data, never user_metadata", async () => {
    const seen: { verifier?: string | null } = {};
    const { provider } = stubbed(async () => ({ data: { user: googleUser }, error: null }), seen);
    const result = await provider.complete(request("gympkce=VERIFIER%2Fx"), "C");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.identity).toMatchObject({
      providerUserId: "auth-user-1",
      subject: "google-sub-1",
      email: "Ana@Example.test",
      emailVerified: true,
      claims: { name: "Ana", preferred_username: "ana1" },
    });
    expect(seen.verifier).toBe("VERIFIER/x");
    expect(result.setCookies.join("\n")).toMatch(/gympkce=; .*Max-Age=0/);
  });

  it("CA-004 a missing or non-true email_verified in identity_data is unverified", async () => {
    const user = {
      ...googleUser,
      identities: [
        { ...googleUser.identities[0]!, identity_data: { sub: "s", email: "a@x.test" } },
      ],
    };
    const { provider } = stubbed(async () => ({ data: { user }, error: null }));
    const result = await provider.complete(request("gympkce=V"), "C");
    expect(result.ok && result.identity.emailVerified).toBe(false);
  });

  it("RF-001 a callback without the PKCE cookie is pkce_missing and never reaches the exchange", async () => {
    let called = false;
    const { provider } = stubbed(async () => {
      called = true;
      return { data: null, error: null };
    });
    const result = await provider.complete(request("other=1"), "C");
    expect(result).toMatchObject({ ok: false, error: { kind: "pkce_missing" } });
    expect(called).toBe(false);
  });

  it("RF-001 a failed exchange is exchange_failed and an exception never escapes", async () => {
    const failing = stubbed(async () => ({ data: null, error: { message: "bad code" } }));
    expect(await failing.provider.complete(request("gympkce=V"), "C")).toMatchObject({
      ok: false,
      error: { kind: "exchange_failed" },
    });
    const throwing = stubbed(async () => {
      throw new Error("boom");
    });
    expect(await throwing.provider.complete(request("gympkce=V"), "C")).toMatchObject({
      ok: false,
      error: { kind: "exchange_failed" },
    });
  });

  it("RF-001 a user without a google identity is non_google and carries the id to discard", async () => {
    const { provider } = stubbed(async () => ({
      data: { user: { id: "u9", identities: [{ provider: "email" }] } },
      error: null,
    }));
    expect(await provider.complete(request("gympkce=V"), "C")).toMatchObject({
      ok: false,
      error: { kind: "non_google", providerUserId: "u9" },
    });
  });

  it("RF-001 discard deletes the provider user through the admin client", async () => {
    const { provider, deleted } = stubbed(async () => ({ data: null, error: null }));
    await provider.discard({ providerUserId: "u7" });
    expect(deleted).toEqual(["u7"]);
  });

  describe("RF-006 discard classifies the admin answer (A-09)", () => {
    const withAdmin = (deleteUser: () => Promise<unknown>) =>
      makeSupabaseGoogleIdentity({
        createClient: () => {
          throw new Error("not used");
        },
        admin: { auth: { admin: { deleteUser } } } as unknown as SupabaseClient,
      });

    it("RF-006 adapter: only a 404 with code user_not_found means already gone; a bare or differently-coded 404 throws", async () => {
      // GoTrue answers {"code":404,"error_code":"user_not_found"}; supabase-js maps it to status 404 + code.
      for (const error of [
        { status: 404, message: "gone" },
        { status: 404, code: "route_not_found", message: "no route" },
        { status: 404, code: "validation_failed", message: "bad id" },
        { code: "user_not_found", message: "no status" },
      ]) {
        await expect(
          withAdmin(async () => ({ data: null, error })).discard({ providerUserId: "u1" }),
          JSON.stringify(error),
        ).rejects.toThrow(/Could not discard/);
      }
    });

    it("RF-006 adapter: a deleteUser call that never answers is cut off after the timeout and throws", async () => {
      const hanging = makeSupabaseGoogleIdentity({
        createClient: () => {
          throw new Error("not used");
        },
        admin: {
          auth: { admin: { deleteUser: () => new Promise(() => undefined) } },
        } as unknown as SupabaseClient,
        discardTimeoutMs: 30,
      });
      await expect(hanging.discard({ providerUserId: "u1" })).rejects.toThrow(
        /Could not discard the provider user: .*timed out/,
      );
    });

    it("RF-006 adapter: admin 404 is success; 401, 403, 429, 5xx and network errors are failures", async () => {
      await expect(
        withAdmin(async () => ({
          data: null,
          error: { status: 404, code: "user_not_found", message: "gone" },
        })).discard({ providerUserId: "u1" }),
      ).resolves.toBeUndefined();

      for (const status of [400, 401, 403, 422, 429, 500, 502, 503]) {
        await expect(
          withAdmin(async () => ({ data: null, error: { status, message: "no" } })).discard({
            providerUserId: "u1",
          }),
          `status ${status}`,
        ).rejects.toThrow(/Could not discard/);
      }
      // a fetch that never got an answer (supabase-js reports status 0) or one that throws outright
      await expect(
        withAdmin(async () => ({
          data: null,
          error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
        })).discard({ providerUserId: "u1" }),
      ).rejects.toThrow(/Could not discard/);
      await expect(
        withAdmin(async () => ({ data: null, error: { message: "no status at all" } })).discard({
          providerUserId: "u1",
        }),
      ).rejects.toThrow(/Could not discard/);
      await expect(
        withAdmin(async () => {
          throw new TypeError("network down");
        }).discard({ providerUserId: "u1" }),
      ).rejects.toThrow();
    });
  });
});
