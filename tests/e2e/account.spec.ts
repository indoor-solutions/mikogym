import { expect, test } from "@playwright/test";
import { ageProviderAuth, resetDatabase } from "./support/db";
import { ANA, BETO, actAs, signInAs } from "./support/sign-in";

test.beforeEach(resetDatabase);

const ABSENT = [
  ["GET", "/api/login/options"],
  ["POST", "/api/login/verify"],
  ["POST", "/api/register/options"],
  ["POST", "/api/pair/create"],
  ["POST", "/api/device-link/create"],
  ["GET", "/api/watch/relay"],
  ["POST", "/api/oidc/link"],
  ["POST", "/api/oidc/unlink"],
  ["POST", "/api/account/passkeys/options"],
  ["POST", "/api/account/password"],
  // routes that exist for one method answer 404, never 405, to the others
  ["POST", "/api/account/passkeys"],
  ["DELETE", "/api/account/passkeys"],
  ["GET", "/api/account/delete"],
  // the SPA's fire-and-forget rest-timer push: absent by design (push is out of scope)
  ["POST", "/api/push/rest-timer"],
  ["POST", "/api/push/rest-timer/cancel"],
] as const;

test.describe("RF-007 passkeys stub and absent routes (real server)", () => {
  test("CA-048 / CA-049 GET /api/account/passkeys is 401 signed out and the constant stub signed in", async ({
    page,
  }) => {
    const signedOut = await page.request.get("/api/account/passkeys");
    expect(signedOut.status()).toBe(401);
    await signInAs(page, ANA);
    const response = await page.request.get("/api/account/passkeys");
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ passkeys: [], password: false, lastWayIn: true });
  });

  test("CA-051 / RF-007 the routes mikogym does not have answer 404 {error:'not found'}", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    for (const [method, path] of ABSENT) {
      const response = await page.request.fetch(path, { method });
      expect(response.status(), `${method} ${path}`).toBe(404);
      expect(await response.json(), `${method} ${path}`).toEqual({ error: "not found" });
    }
  });
});

test.describe("RF-006 account deletion through reauth (real server, fake IdP)", () => {
  test("CA-047 / CA-044 reauth confirms, then the typed name deletes the account and its data", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    const before = await page.context().cookies();
    const oldSession = before.find((cookie) => cookie.name === "gymsid")!.value;

    // Past the 5-minute window the delete is refused until the reauth below really happens.
    await ageProviderAuth();
    const stale = await page.request.post("/api/account/delete", {
      data: { name: "Ana", provider: true },
    });
    expect(stale.status()).toBe(403);
    expect((await stale.json()).code).toBe("reauth-required");

    // The SPA's reauth: the provider sign-in again, back on settings/account.
    await page.goto("/api/oidc/start?mode=reauth");
    await page.waitForURL(/\/#\/settings\/account$/);
    const after = (await page.context().cookies()).find((cookie) => cookie.name === "gymsid")!;
    expect(after.value).not.toBe(oldSession);

    const wrong = await page.request.post("/api/account/delete", {
      data: { name: "Not Ana", provider: true },
    });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).code).toBe("confirm-name");

    const done = await page.request.post("/api/account/delete", {
      data: { name: "Ana", provider: true },
    });
    expect(done.status()).toBe(200);
    expect(await done.json()).toEqual({ ok: true });
    expect((await page.request.get("/api/me")).status()).toBe(401);
  });

  test("CA-045 reauth as another Google account is refused and keeps the session", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    const session = (await page.context().cookies()).find((cookie) => cookie.name === "gymsid")!;
    await actAs(page.context(), BETO);
    await page.goto("/api/oidc/start?mode=reauth");
    await page.waitForURL(/oidc-error=wrong-account/);
    expect(page.url()).toMatch(/#\/settings\/account$/);
    const still = (await page.context().cookies()).find((cookie) => cookie.name === "gymsid")!;
    expect(still.value).toBe(session.value);
  });
});
