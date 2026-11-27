import type { FlowMode } from "../ports";

/** A redirect carrying a code or a state must not leak it onward, nor be cached (upstream routes.js:64-65). */
export const NO_LEAK = {
  "cache-control": "no-store",
  pragma: "no-cache",
  "referrer-policy": "no-referrer",
} as const;

export function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, ...NO_LEAK });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}

/** Where a browser lands: the app, with what happened in the query (the SPA reads `oidc`/`oidc-error` once at boot). */
export function landing(origin: string, query: string, mode: FlowMode | null = null): string {
  return `${origin}/?${query}#/${mode === "reauth" ? "settings/account" : ""}`;
}
