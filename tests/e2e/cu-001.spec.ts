import { expect, devices, test } from "@playwright/test";
import { resetDatabase } from "./support/db";
import { dismissOnboarding, logFreeWorkout } from "./support/spa";
import { actAs, ANA, signInAs, STRANGER } from "./support/sign-in";

test.beforeEach(resetDatabase);

test.describe("CU-001 walking skeleton", () => {
  test("CA-001 a listed person signs in with Google (fake IdP) and lands on the app", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    await expect(page).toHaveURL(/\/#\/home$/);
    await expect(page.getByText("Hola Ana")).toBeVisible();
    const cookies = await page.context().cookies();
    expect(cookies.map((cookie) => cookie.name)).toContain("gymsid");
    expect((await page.request.get("/api/me")).status()).toBe(200);
  });

  test("CU-001 a workout logged on device A appears on device B after the rev poll", async ({
    page: deviceA,
    browser,
    baseURL,
  }) => {
    await signInAs(deviceA, ANA);
    await dismissOnboarding(deviceA);

    const contextB = await browser.newContext({ ...devices["iPhone 15"], baseURL });
    try {
      const deviceB = await contextB.newPage();
      await signInAs(deviceB, ANA);
      await dismissOnboarding(deviceB);
      await expect(deviceB.getByText(/0 esta semana/)).toBeVisible();

      await logFreeWorkout(deviceA);

      // The SPA asks for the revision when the page becomes visible again (rate limited to once per 3 s) or every 30 s.
      await deviceB.waitForTimeout(3500);
      const revCheck = deviceB.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/data/rev",
      );
      const pull = deviceB.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/data" && response.request().method() === "GET",
      );
      await deviceB.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      expect((await revCheck).status()).toBe(200);
      expect((await pull).status()).toBe(200);
      await expect(deviceB.getByText(/1 esta semana/)).toBeVisible();
    } finally {
      await contextB.close();
    }
  });

  test("CA-002 an unlisted person sees the group error and has no session", async ({ page }) => {
    await actAs(page.context(), STRANGER);
    const callback = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/oidc/callback",
    );
    await page.goto("/api/oidc/start");
    const response = await callback;
    expect(response.status()).toBe(302);
    expect(response.headers()["location"]).toContain("oidc-error=group");
    await expect(page.getByText("Hola Eve")).toHaveCount(0);
    expect((await page.request.get("/api/me")).status()).toBe(401);
    const cookies = await page.context().cookies();
    expect(cookies.map((cookie) => cookie.name)).not.toContain("gymsid");
  });
});
