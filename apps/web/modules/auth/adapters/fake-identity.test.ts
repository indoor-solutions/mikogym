import { describe, expect, it } from "vitest";
import { FAKE_IDENTITY_COOKIE, makeFakeIdentityProvider } from "./fake-identity";

const identity = {
  providerUserId: "au1",
  subject: "sub1",
  email: "ana@x.test",
  emailVerified: true,
  claims: { name: "Ana" },
};

const req = (url: string, cookie?: string) =>
  new Request(url, { headers: cookie ? { cookie } : {} });

describe("RF-001 fake identity provider (loopback only)", () => {
  it("RF-001 start redirects to the callback with a fake code and refuses a non-loopback callback", async () => {
    const fake = makeFakeIdentityProvider();
    const { redirectUrl } = await fake.start({
      callbackUrl: "http://127.0.0.1:3003/api/oidc/callback?state=S",
    });
    const url = new URL(redirectUrl);
    expect(url.searchParams.get("state")).toBe("S");
    expect(url.searchParams.get("code")).toBe("fake");
    await expect(
      fake.start({ callbackUrl: "https://mikogym.example.test/api/oidc/callback?state=S" }),
    ).rejects.toThrow(/loopback/);
  });

  it("RF-001 returns the fixed identity or error of an integration test and records discards", async () => {
    const ok = makeFakeIdentityProvider({ identity });
    const result = await ok.complete(req("http://127.0.0.1:3003/cb"), "fake");
    expect(result.ok && result.identity.email).toBe("ana@x.test");
    await ok.discard({ providerUserId: "au1" });
    expect(ok.discarded).toEqual(["au1"]);
    const bad = makeFakeIdentityProvider({ error: { kind: "exchange_failed" } });
    expect(await bad.complete(req("http://127.0.0.1:3003/cb"), "fake")).toMatchObject({
      ok: false,
      error: { kind: "exchange_failed" },
    });
  });

  it("RF-001 reads the e2e identity from the loopback cookie and refuses a non-loopback host", async () => {
    const fake = makeFakeIdentityProvider();
    const cookie = `${FAKE_IDENTITY_COOKIE}=${encodeURIComponent(JSON.stringify(identity))}`;
    const good = await fake.complete(req("http://127.0.0.1:3003/cb", cookie), "fake");
    expect(good.ok && good.identity.subject).toBe("sub1");
    expect((await fake.complete(req("https://evil.test/cb", cookie), "fake")).ok).toBe(false);
    expect((await fake.complete(req("http://127.0.0.1:3003/cb"), "fake")).ok).toBe(false);
    expect((await fake.complete(req("http://127.0.0.1:3003/cb", cookie), null)).ok).toBe(false);
  });
});
