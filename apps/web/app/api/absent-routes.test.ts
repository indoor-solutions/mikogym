import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const API = fileURLToPath(new URL(".", import.meta.url));

/** Every `route.ts` under app/api as the URL pattern Next serves it ("[...path]" is the catch-all). */
function routePatterns(dir = API): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return routePatterns(full);
    if (entry !== "route.ts") return [];
    const folder = relative(API, dir).split(sep).filter(Boolean).join("/");
    return [`/api${folder ? `/${folder}` : ""}`];
  });
}

// The whole API surface of mikogym. A new entry here is a deliberate contract change (SRS RF-007).
const SERVED = [
  "/api/[...path]",
  "/api/account/delete",
  "/api/account/passkeys",
  "/api/config",
  "/api/data",
  "/api/data/rev",
  "/api/health",
  "/api/logout",
  "/api/logout/all",
  "/api/me",
  "/api/oidc/callback",
  "/api/oidc/start",
];

/** What an unmatched path falls through to: the catch-all that answers 404 {error:'not found'}. */
const ABSENT = [
  "/api/login/options",
  "/api/login/verify",
  "/api/register/options",
  "/api/register/verify",
  "/api/pair/create",
  "/api/pair/redeem",
  "/api/device-link/create",
  "/api/device-link/redeem",
  "/api/watch/relay",
  "/api/oidc/link",
  "/api/oidc/unlink",
  "/api/account/passkeys/options",
  "/api/account/passkeys/verify",
  "/api/account/passkeys/rename",
  "/api/account/password",
  "/api/account/email",
  "/api/account/device-link",
];

/** Does a Next route pattern match the URL path? A literal segment wins over the catch-all, as in Next. */
function resolve(path: string, patterns: string[]): string {
  const segments = path.split("/").filter(Boolean);
  const exact = patterns.find(
    (pattern) =>
      !pattern.includes("[") && pattern.split("/").filter(Boolean).join("/") === segments.join("/"),
  );
  return exact ?? "/api/[...path]";
}

describe("RF-007 absent routes", () => {
  it("RF-007 the only route files under app/api are the served contract", () => {
    expect(routePatterns().sort()).toEqual([...SERVED].sort());
  });

  it("CA-051 /api/login/options answers 404", async () => {
    const patterns = routePatterns();
    expect(resolve("/api/login/options", patterns)).toBe("/api/[...path]");
    const catchAll = await import("./[...path]/route");
    for (const method of ["GET", "POST"] as const) {
      const response = await catchAll[method](
        new Request("http://127.0.0.1:3003/api/login/options", { method }),
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not found" });
    }
  });

  it("RF-007 /api/register/*, /api/pair/*, /api/device-link/*, /api/watch/*, /api/oidc/link, /api/oidc/unlink, other /api/account/* answer 404", () => {
    const patterns = routePatterns();
    for (const path of ABSENT) {
      expect(resolve(path, patterns), path).toBe("/api/[...path]");
    }
  });

  it("RF-007 the account routes answer 404 (never 405) to a method they do not offer", async () => {
    const delete_ = await import("./account/delete/route");
    const passkeys = await import("./account/passkeys/route");
    for (const [route, offered] of [
      [delete_, "POST"],
      [passkeys, "GET"],
    ] as const) {
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const) {
        if (method === offered) continue;
        const response = await route[method](
          new Request("http://127.0.0.1:3003/api/account/x", { method }),
        );
        expect(response.status, `${method} on an account route`).toBe(404);
        expect(response.headers.get("cache-control")).toBe("no-store");
        if (method !== "HEAD") expect(await response.json()).toEqual({ error: "not found" });
      }
    }
  });
});
