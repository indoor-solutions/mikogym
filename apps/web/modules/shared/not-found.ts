import { json } from "./http-json";

/** `404 {error:'not found'}` for a method a route does not offer (upstream server.js:3730), never Next's 405. */
export function notFound(_request?: Request): Response {
  return json({ error: "not found" }, 404);
}
