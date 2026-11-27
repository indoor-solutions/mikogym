import { expect, test } from "@playwright/test";

test.describe("SCF-030 e2e shell", () => {
  test("SCF-030 iPhone WebKit loads / and the SPA boot calls GET /api/config", async ({ page }) => {
    const configCall = page.waitForRequest(
      (request) => request.method() === "GET" && new URL(request.url()).pathname === "/api/config",
    );
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["content-type"]).toContain("text/html");
    await configCall;
    expect(page.url()).toMatch(/^http:\/\/127\.0\.0\.1:3103\/(#.*)?$/);
  });
});
