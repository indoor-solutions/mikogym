import { json } from "@/modules/shared/http-json";

// Unknown /api route: `404 {error:'not found'}` for every method (upstream server.js:3730).
function notFound(_request?: Request): Response {
  return json({ error: "not found" }, 404);
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const HEAD = notFound;
export const OPTIONS = notFound;
