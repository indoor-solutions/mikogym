import { forClient, type CommitDeps } from "@mikogym/domain";
import { csrfRefusal } from "../../shared/csrf-guard";
import { json } from "../../shared/http-json";
import { withStoreGuard } from "../../shared/store-unavailable";
import { MAX_BODY, readJsonBody } from "../../shared/read-json-body";
import type { SessionRecord } from "../../session/ports";
import { putState } from "../application/put-state";
import type { StateRepository } from "../ports";

export type DataDeps = CommitDeps & {
  repo: StateRepository;
  session: (request: Request) => Promise<SessionRecord | null>;
  origin: string;
};

const NOT_SIGNED_IN = () => json({ error: "not signed in" }, 401);

/** GET /api/data, GET /api/data/rev and PUT /api/data (RF-005). Every query is scoped to the session's profile. */
export function makeDataHandlers(deps: DataDeps) {
  const sessionOf = (request: Request) => deps.session(request);

  return {
    get: withStoreGuard(async (request: Request): Promise<Response> => {
      const current = await sessionOf(request);
      if (!current) return NOT_SIGNED_IN();
      const stored = await deps.repo.readText(current.profileId);
      if (!stored) return json({ state: null, rev: 0 });
      let doc: unknown;
      try {
        doc = JSON.parse(stored.text);
      } catch {
        return json({ error: "state unreadable" }, 503);
      }
      if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
        return json({ error: "state unreadable" }, 503);
      }
      const rev = (doc as { _rev?: unknown })._rev;
      const revision = typeof rev === "number" && rev ? rev : 0;
      const served = forClient(doc as Record<string, unknown>);
      // Without server notes to strip the stored text goes out as written: key order and bytes are preserved.
      const state = served === doc ? stored.text : JSON.stringify(served);
      return new Response(`{"state":${state},"rev":${revision}}`, {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    }),

    rev: withStoreGuard(async (request: Request): Promise<Response> => {
      const current = await sessionOf(request);
      if (!current) return NOT_SIGNED_IN();
      const { rev, wid } = await deps.repo.readRev(current.profileId);
      return json({ rev, ...(wid ? { wid } : {}) });
    }),

    put: withStoreGuard(async (request: Request): Promise<Response> => {
      const refusal = csrfRefusal(request, deps.origin);
      if (refusal) return refusal;
      const current = await sessionOf(request);
      if (!current) return NOT_SIGNED_IN();
      const read = await readJsonBody(request, MAX_BODY);
      if (!read.ok) return read.response;
      const result = await putState(deps, current.profileId, read.body);
      return json(result.body, result.status);
    }),
  };
}
