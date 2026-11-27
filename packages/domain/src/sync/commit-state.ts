export type Doc = Record<string, unknown>;

export type StampPutOptions = {
  overRead: boolean;
  stamped: boolean;
  report: { changed?: boolean };
};
/** The vendored upstream `stampPut` (api/sync-stamps.js:589), injected so the domain stays deterministic. */
export type StampPut = (cur: Doc | null, next: Doc, options: StampPutOptions) => unknown;

export type CommitDeps = { stampPut: StampPut; newWid: () => string };

/** What the repository writes in one UPDATE: the exact JSON text plus the committed `_rev` and `_wid`. */
export type StoredState = { text: string; rev: number; wid: string | null };

export type CommitResult = { status: 200 | 400; body: unknown; stored: StoredState | null };

const WID_KEEP = 50; // api/server.js:243

const invalid = (): CommitResult => ({
  status: 400,
  body: { error: "invalid state" },
  stored: null,
});

/**
 * The write every PUT /api/data ends in (api/server.js:530-584). `state` is mutated, like upstream.
 * No IO: the caller writes `stored` atomically.
 */
export function commitState(
  cur: Doc | null,
  state: Doc,
  { overRead = false, stamped = false }: { overRead?: boolean; stamped?: boolean },
  deps: CommitDeps,
): CommitResult {
  const curRev = typeof cur?._rev === "number" && cur._rev ? cur._rev : 0;
  delete state.active; // in-progress workouts stay device-local
  const storedReset = Number(cur?.resetAt) || 0;
  if (cur && storedReset > (Number(state.resetAt) || 0)) {
    state.resetAt = cur.resetAt;
    if (cur.resetIds && typeof cur.resetIds === "object") state.resetIds = cur.resetIds;
    else delete state.resetIds;
  }
  const report: { changed?: boolean } = {};
  try {
    deps.stampPut(cur, state, { overRead, stamped, report });
  } catch (error) {
    if (error instanceof RangeError) return invalid();
    throw error;
  }
  state._rev = curRev + 1; // server-owned
  // A put-back for a non-stamping writer goes in one revision further (api/server.js:549-557).
  if (report.changed) state._rev = curRev + 2;
  const previous = Array.isArray(cur?._wids) ? (cur._wids as unknown[]) : [];
  state._wids = [...previous, ...(cur?._wid ? [cur._wid] : [])]
    .filter((x): x is string => typeof x === "string")
    .slice(-WID_KEEP);
  state._wid = deps.newWid();
  let text: string;
  try {
    text = JSON.stringify(state);
  } catch (error) {
    if (error instanceof RangeError) return invalid();
    throw error;
  }
  return {
    status: 200,
    body: { ok: true, ts: state._ts || null, rev: curRev + 1, wid: state._wid },
    stored: {
      text,
      rev: state._rev as number,
      wid: typeof state._wid === "string" ? state._wid : null,
    },
  };
}
