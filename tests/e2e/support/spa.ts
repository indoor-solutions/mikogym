import { expect, type Page } from "@playwright/test";

/** First-run prompts of the SPA (module choice, tour, streak strictness). Each is skipped when it is not shown. */
export async function dismissOnboarding(page: Page): Promise<void> {
  await page
    .getByRole("radio", { name: /Todo/ })
    .click({ timeout: 4000 })
    .catch(() => {});
  await page
    .getByRole("button", { name: "Saltar" })
    .click({ timeout: 2000 })
    .catch(() => {});
  await page
    .getByRole("button", { name: "Guardar" })
    .click({ timeout: 2000 })
    .catch(() => {});
}

/** Starts a free workout, logs one set of push-ups and finishes it from the "finish early" dialog. */
export async function logFreeWorkout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Elegir otro entrenamiento" }).click();
  await page.getByRole("button", { name: /Entrenamiento libre/ }).click();
  await page.getByRole("button", { name: "Añadir ejercicio" }).click();
  await page.getByPlaceholder(/Buscar entre/).fill("flexiones");
  await page.getByRole("button", { name: "Añadir «Flexiones (Push-Up)»" }).click();
  await page.keyboard.press("Escape");
  await page.locator('[aria-label="Serie 1 hecha"]').click();
  await page.getByRole("button", { name: "Saltar" }).click(); // the rest timer that starts after a set
  await page.locator("button.btn:has-text('Terminar')").first().click();
  await page.getByRole("button", { name: "Terminar y guardar" }).click();
  await expect(page.getByText("¡Entrenamiento completado!")).toBeVisible();
}
