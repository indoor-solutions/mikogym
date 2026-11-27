import { csrfRefusal } from "./csrf-guard";
import { MAX_BODY, readJsonBody, type JsonBody } from "./read-json-body";

export type MutationHandler = (request: Request, body: JsonBody) => Promise<Response> | Response;

/**
 * Wraps a mutating route: CSRF first (a refused request never reaches the handler), then the capped JSON body.
 * `getOrigin` is injected so tests do not need the full runtime config.
 */
export function withMutation(
  handler: MutationHandler,
  getOrigin: () => string,
  options: { maxBody?: number } = {},
): (request: Request) => Promise<Response> {
  return async (request) => {
    const refusal = csrfRefusal(request, getOrigin());
    if (refusal) return refusal;
    const read = await readJsonBody(request, options.maxBody ?? MAX_BODY);
    if (!read.ok) return read.response;
    return handler(request, read.body);
  };
}
