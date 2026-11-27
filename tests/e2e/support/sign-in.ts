import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";

/** The cookie the fake identity provider reads on loopback only (apps/web/modules/auth/adapters/fake-identity.ts). */
const FAKE_IDENTITY_COOKIE = "gym_fake_identity";
const HOST = "127.0.0.1";

export type FakePerson = { email: string; name: string };
export const ANA: FakePerson = { email: "ana@e2e.test", name: "Ana" };
export const BETO: FakePerson = { email: "beto@e2e.test", name: "Beto" };
export const STRANGER: FakePerson = { email: "eve@e2e.test", name: "Eve" };

/** Chooses who the fake Google will answer as for the next sign-in on this browser context. */
export async function actAs(context: BrowserContext, person: FakePerson, subject = person.email) {
  const identity = {
    providerUserId: randomUUID(),
    subject,
    email: person.email,
    emailVerified: true,
    claims: { name: person.name, email: person.email, sub: subject },
  };
  await context.addCookies([
    {
      name: FAKE_IDENTITY_COOKIE,
      value: encodeURIComponent(JSON.stringify(identity)),
      domain: HOST,
      path: "/",
    },
  ]);
}

/** Signs in through the real /api/oidc/start -> fake IdP -> /api/oidc/callback round trip. */
export async function signInAs(page: Page, person: FakePerson) {
  await actAs(page.context(), person);
  await page.goto("/api/oidc/start");
  await page.waitForURL((url) => url.pathname === "/");
}
