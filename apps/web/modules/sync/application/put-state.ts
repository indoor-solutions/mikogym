import { commitState, forClient, validatePut, type CommitDeps, type Doc } from "@mikogym/domain";
import type { StateRepository } from "../ports";

/** Largest `{state, rev}` body any GET or 409 may carry (Vercel's 4.5 MB response limit, D3). */
export const MAX_STORED_BODY = 4_000_000;

export type PutDeps = CommitDeps & { repo: StateRepository };
export type PutResult = { status: number; body: unknown };

const bodyBytes = (state: Doc, rev: number): number =>
  Buffer.byteLength(JSON.stringify({ state: forClient(state), rev }));

/**
 * PUT /api/data (RF-005, ADR 0005). Fails closed: every refusal (400, 401, 409, 413, 503) leaves the rows untouched,
 * because nothing is written until the whole decision is made inside the locked transaction.
 */
export async function putState(
  deps: PutDeps,
  profileId: string,
  body: Record<string, unknown>,
): Promise<PutResult> {
  const valid = validatePut(body);
  if (!valid.ok) return { status: 400, body: { error: valid.error } };

  return deps.repo.withLockedState(profileId, async ({ current, write }): Promise<PutResult> => {
    if (current.kind === "no-profile") return { status: 401, body: { error: "not signed in" } };
    if (current.kind === "unreadable") return { status: 503, body: { error: "state unreadable" } };
    const cur = current.kind === "doc" ? current.doc : null;
    const curRev = typeof cur?._rev === "number" && cur._rev ? cur._rev : 0;

    const { baseRev, baseWid } = body;
    if (
      (baseRev != null && baseRev !== curRev) ||
      (baseRev != null && typeof baseWid === "string" && cur?._wid && baseWid !== cur._wid)
    ) {
      return { status: 409, body: { error: "conflict", rev: curRev, state: forClient(cur) } };
    }

    const done = commitState(
      cur,
      valid.state,
      { overRead: baseRev != null && baseRev === curRev, stamped: body.stamped === true },
      deps,
    );
    if (done.status !== 200 || !done.stored) return { status: done.status, body: done.body };

    // Stored-size cap (A-03/B-06): put-back and merge can grow the document past what the request cap saw. Every
    // stored document passes this, so GET and 409 bodies can never exceed it.
    if (bodyBytes(valid.state, done.stored.rev) > MAX_STORED_BODY) {
      return { status: 413, body: { error: "body too large" } };
    }
    await write(done.stored);
    return { status: 200, body: done.body };
  });
}
