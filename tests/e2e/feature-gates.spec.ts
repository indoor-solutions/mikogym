import { expect, test, type Locator } from "@playwright/test";
import { resetDatabase } from "./support/db";
import { dismissOnboarding, logFreeWorkout } from "./support/spa";
import { ANA, signInAs } from "./support/sign-in";

test.beforeEach(resetDatabase);

const DROPPED = [
  "/api/coach",
  "/api/integrations",
  "/api/sharing",
  "/api/trainer",
  "/api/tokens",
  "/api/calendar",
  "/api/media",
];
const isDropped = (pathname: string) =>
  DROPPED.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

const SCREENS = [
  "home",
  "workout",
  "routine-edit",
  "library",
  "stats",
  "settings-account",
  "settings-alerts",
  "settings-data",
] as const;

test.describe("RF-003 feature gates", () => {
  test("CA-019 a signed-in session never calls /api/coach, /api/integrations, /api/sharing, /api/trainer, /api/tokens, /api/calendar or /api/media", async ({
    page,
  }) => {
    const calls: string[] = [];
    const reached = new Set<string>();
    page.on("request", (request) => {
      const pathname = new URL(request.url()).pathname;
      if (pathname.startsWith("/api/")) calls.push(`${request.method()} ${pathname}`);
    });
    const visit = async (
      screen: (typeof SCREENS)[number],
      hash: RegExp,
      text: string | RegExp | Locator,
    ) => {
      await expect(page).toHaveURL(hash);
      const target = typeof text === "object" && "first" in text ? text : page.getByText(text);
      await expect(target.first()).toBeVisible();
      reached.add(screen);
    };
    const go = async (hash: string) => {
      await page.evaluate((target) => {
        location.hash = target;
      }, hash);
    };

    await signInAs(page, ANA);
    await dismissOnboarding(page);
    await visit("home", /#\/home$/, "Hola Ana");

    // [A-15/B-10] every screen below must be reached before the absence of dropped calls means anything.
    await logFreeWorkout(page);
    await visit("workout", /#\/workout$/, "¡Entrenamiento completado!");
    await page.getByRole("button", { name: "¡Genial!" }).click();

    await go("#/plan");
    await expect(page.getByRole("button", { name: "Nueva rutina" })).toBeVisible();
    await page.getByRole("button", { name: "Nueva rutina" }).click();
    await visit("routine-edit", /#\/plan\/r\//, page.getByLabel("Nombre de la rutina"));
    await go("#/library");
    await visit("library", /#\/library$/, page.getByRole("heading", { name: "Ejercicios" }));
    await go("#/stats");
    await visit("stats", /#\/stats$/, "Progreso");
    await go("#/settings/account");
    await visit("settings-account", /#\/settings\/account$/, "Cuenta");
    await go("#/settings/alerts");
    await visit("settings-alerts", /#\/settings\/alerts$/, "Avisos del temporizador");
    await go("#/settings/data");
    await visit("settings-data", /#\/settings\/data$/, "Datos y copias");
    await page.waitForTimeout(1000); // let late fetches of the last screen show up in the trace

    expect([...reached].sort()).toEqual([...SCREENS].sort());
    const dropped = calls.filter((call) => isDropped(call.split(" ")[1]!));
    expect(dropped).toEqual([]);
  });

  test("CA-020 finishing a workout POSTs /api/activity, gets 404 and shows no error", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    await dismissOnboarding(page);
    const activity: Array<{ method: string; status: number }> = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/api/activity") {
        activity.push({ method: response.request().method(), status: response.status() });
      }
    });
    await logFreeWorkout(page);
    await page.waitForTimeout(500);
    expect(activity.length).toBeGreaterThan(0);
    expect(activity.every((call) => call.method === "POST" && call.status === 404)).toBe(true);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText(/no se pudo|error/i)).toHaveCount(0);
  });
});
