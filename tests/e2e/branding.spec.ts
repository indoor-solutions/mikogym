import { expect, test } from "@playwright/test";
import { resetDatabase } from "./support/db";
import { dismissOnboarding } from "./support/spa";
import { ANA, signInAs } from "./support/sign-in";

test.beforeEach(resetDatabase);

test.describe("RF-008 mikogym SPA on iPhone", () => {
  test("CA-052 signed out: only the Google button, Spanish copy", async ({ page }) => {
    await page.goto("/");
    const google = page.getByRole("button", { name: "Iniciar sesión con Google" });
    await expect(google).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(1);
    for (const gone of [
      /passkey/i,
      /contraseña/i,
      /invitado/i,
      /sin cuenta/i,
      /Admin/,
      /perfil nuevo/i,
    ]) {
      await expect(page.getByText(gone)).toHaveCount(0);
    }
  });

  test("CA-055 a device with no language preference shows Spanish and other languages stay selectable", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    await dismissOnboarding(page);
    await expect(page.getByText("Hola Ana")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("es");
    await page.evaluate(() => {
      location.hash = "#/settings/units";
    });
    await page.getByText("Idioma", { exact: true }).first().click();
    await expect(page.getByText("English").first()).toBeVisible();
    await expect(page.getByText("Deutsch").first()).toBeVisible();
  });

  test("CA-054 the served manifest and title say mikogym with theme-color #0c0e12", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("mikogym");
    // The served HTML, not the live DOM: the SPA retints theme-color at runtime for the chosen theme.
    const html = await (await request.get("/")).text();
    expect(html).toContain('<meta name="theme-color" content="#0c0e12">');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      "content",
      "mikogym",
    );
    const manifest = await (await request.get("/manifest.json")).json();
    expect(manifest.name).toBe("mikogym");
    expect(manifest.short_name).toBe("mikogym");
    expect(manifest.theme_color).toBe("#0c0e12");
    for (const icon of manifest.icons) {
      expect((await request.get(`/${icon.src}`)).status(), icon.src).toBe(200);
    }
  });

  test("CA-056 Settings footer shows the source link, Gym visual attribution and NOTICE link", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    await dismissOnboarding(page);
    await page.evaluate(() => {
      location.hash = "#/settings/about";
    });
    const footer = page.locator(".sp-version");
    await expect(footer).toBeVisible();
    const source = footer.getByRole("link", { name: "Código fuente" });
    await expect(source).toHaveAttribute("href", "https://github.com/indoor-solutions/mikogym");
    await expect(footer).toContainText("Exercise media © Aliaksandr Makatserchyk");
    await expect(footer.getByRole("link", { name: "Gym visual" })).toHaveAttribute(
      "href",
      "https://gymvisual.com/",
    );
    await expect(footer.getByRole("link", { name: "NOTICE.md" })).toHaveAttribute(
      "href",
      "https://github.com/indoor-solutions/mikogym/blob/main/NOTICE.md",
    );
    await expect(footer.getByRole("link", { name: "openGym" })).toHaveCount(0);
  });

  test("CA-050 the account page has no Passkeys, provider, device code or pairing rows and keeps sign out", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    await dismissOnboarding(page);
    await page.evaluate(() => {
      location.hash = "#/settings/account";
    });
    await expect(page.getByText("Cerrar sesión", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Cerrar sesión en todos los dispositivos")).toBeVisible();
    for (const gone of ["Passkeys", "Añadir otro dispositivo", "Emparejar la app móvil"]) {
      await expect(page.getByText(gone)).toHaveCount(0);
    }
  });

  test("RF-008 P5 there is no Reminders page and /settings/reminders goes back to Settings", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    await dismissOnboarding(page);
    await page.evaluate(() => {
      location.hash = "#/settings/reminders";
    });
    await expect(page).toHaveURL(/#\/settings$/);
    await expect(page.getByText("Notificaciones push")).toHaveCount(0);
  });
});
