import { csrfDecision } from "@mikogym/domain";
import { json } from "./http-json";

/** `null` when the request may proceed, else the contract's 403 (upstream api/server.js:3746). */
export function csrfRefusal(request: Request, origin: string): Response | null {
  const allowed = csrfDecision(
    {
      method: request.method,
      secFetchSite: request.headers.get("sec-fetch-site"),
      origin: request.headers.get("origin"),
    },
    origin,
  );
  if (allowed) return null;
  return json(
    { error: "cross-origin request refused", code: "origin-mismatch", expected: origin },
    403,
  );
}
