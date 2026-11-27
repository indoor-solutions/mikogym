# State sync: one row per profile, atomic compare-and-write, 409 with zero mutation

Status: accepted (2026-11-26)

Each profile has one `profile_state` row (`state` jsonb, `rev`). `PUT /api/data` runs in one transaction: `select ... for update` on the row, compare `baseRev`/`baseWid` with the stored values, and on mismatch answer `409 {error:'conflict', rev, state}` having written nothing; otherwise run upstream `stampPut` (`api/sync-stamps.js`, reused unchanged), set the server-owned fields exactly as upstream `commitState` (`_rev`, `_wid`, `_wids` capped 50, `resetAt` monotonic with `resetIds`, `active` removed) and commit. Upstream relies on a synchronous single-process read-compare-write (server.js:3216-3218); on Vercel concurrent instances make the row lock the authority. The pre-check outside the lock is advisory (owner rule: fail closed; the atomic claim stays inside the transaction). Validation, `_rev = cur+2` after a stamp put-back, and response shapes are in `docs/research/opengym-api-contract.md` section 3.

## Considered Options

- Optimistic update with `where rev = $base` and no lock: viable, but `stampPut` must read the current row first, so the lock keeps read and write consistent.
- Re-implement the stamping server side: rejected; it is subtle, tested upstream and must stay in parity with `frontend/src/lib/sync-merge.js`.

## Consequences

- A re-vendoring must diff `api/sync-stamps.js` and `commitState`; the parity test upstream (`sync-stamps-parity.test.js`) keeps running.
- Request body cap is an open risk (SRS PD-01).

## Amendment 2026-11-26 (SRS 0.2)

- State is text; `rev`/`wid` columns are read by `/api/data/rev` without touching the state text. Body cap is 4,000,000 bytes.
