import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3103";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    {
      // iPhone viewport on WebKit (ADR 0007).
      name: "iphone",
      use: { ...devices["iPhone 15"] },
    },
  ],
  webServer: {
    // The SPA must be in apps/web/public before the Next build (`pnpm build:spa`).
    command: "pnpm build:spa && pnpm build && pnpm start:e2e",
    url: `${baseURL}/api/health`, // a 2xx that does not depend on the page under test
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    // The fake identity provider is selectable only on this loopback origin (guarded at boot).
    env: {
      AUTH_IDENTITY_PROVIDER: "fake",
      ORIGIN: baseURL,
      ALLOWED_EMAILS: "ana@e2e.test,beto@e2e.test",
      // Local Supabase Storage for /exercise-media (RF-009): `supabase status -o env` names, exported by CI. The local
      // Storage accepts the service-role JWT as the server key. Empty when absent, so the media specs fail loudly.
      SUPABASE_URL: process.env.API_URL ?? "",
      SUPABASE_PUBLISHABLE_KEY: process.env.PUBLISHABLE_KEY ?? "",
      SUPABASE_SECRET_KEY: process.env.SERVICE_ROLE_KEY ?? "",
      DATABASE_URL:
        process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55622/postgres",
    },
  },
});
