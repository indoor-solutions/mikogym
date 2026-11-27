const trimSlashes = (value: string): string => value.replace(/\/+$/, "");

/**
 * CSRF decision for a request (upstream api/server.js:885-910, minus the Bearer branch).
 * `true` means the request may proceed. Safe methods always pass.
 */
export function csrfDecision(
  request: { method: string; secFetchSite: string | null; origin: string | null },
  origin: string,
): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  if (request.secFetchSite) {
    return request.secFetchSite === "same-origin" || request.secFetchSite === "none";
  }
  // No Origin at all: no browser sent this (curl, scripts); upstream accepts it (CA-067, D1).
  if (!request.origin) return true;
  return trimSlashes(request.origin) === trimSlashes(origin);
}
