# mikogym v1 implementation plan

Status: draft for owner review (2026-11-26). Planner: prometheus. Inputs: `docs/srs/SRS.md` v0.1, `docs/adr/0001-0009`, `CONTEXT.md`, `docs/research/opengym-api-contract.md`, upstream openGym `e4a68a94` (read-only clone), house precedent `mikotareas` (`f36f22b`).

Upstream paths below are relative to the upstream root (`frontend/...`, `api/...`). Precedent paths are relative to `/Users/bl00d/indoor-solutions/mikotareas`.

## 0. Objective and shape

Ship the openGym SPA, unchanged except for numbered patches, behind a Next 16 backend on Vercel Hobby + Supabase free that honours the upstream API contract. Google is the only sign-in, there is an allow-list of 4, and mutations fail closed. Scope covers CU-001 and RF-001..RF-010.

```
Browser (openGym SPA, HashRouter, base './')
  |  same origin: https://mikogym.indoorsolutions.cloud
  v
Vercel (apps/web, Next 16)
  /                -> rewrite to /index.html (static, no function)
  /assets/*, sw.js, manifest.json, locales chunks -> static (public/, copied from the SPA build)
  /api/*           -> route handlers (modules/*) --postgres.js--> Supabase Postgres (RLS deny-all)
  /api/oidc/*      -> IdentityProvider port --(PKCE exchange only)--> Supabase Auth --> Google
  /exercise-media/* -> session check -> Supabase Storage (private bucket)   [D4 decides 302 vs proxy]
  /<anything else> -> 302 /
```

Phases and gates:

| Phase | Content | Gate |
|---|---|---|
| P0 | Scaffold, vendoring, toolchain, CI | CI green on `main`; upstream SPA suite matches the clean-clone baseline |
| P1 | Walking skeleton CU-001 (RF-001..005, RF-010) | All P1 CAs green (unit + integration + e2e) |
| P2 | RF-006 account delete + reauth, RF-007 stub | All P2 CAs green |
| P3 | RF-008 branding + patches | All P3 CAs green; upstream suite still green |
| P4 | RF-009 exercise media | All P4 CAs green; bucket verified |
| P5 | Delivery (Vercel + hosted Supabase + domain) | Production smoke green; SRS updated |

Owner decisions that block a task are marked **[Dn]** (section 12). A task carrying an open [Dn] does not start until D is answered.

## 1. Executor instructions (forward verbatim to every executor: atlas, sisyphus, hephaestus, jd-fix-agent)

1. **Strict TDD.** Write the failing test first. Paste the runner output verbatim: RED before the production code, GREEN after. No paraphrase. Never write "verified", "tested" or "works" without runner output.
2. **Immutable tests.** Never delete, skip, comment out or weaken a failing test or its assertions to make a suite pass. Fix the root cause, or report the failure honestly. A changed test expectation needs explicit owner approval, with the reason stated (the test is wrong, or the spec changed). This applies to the 898 vendored upstream test files too: an upstream test that a patch invalidates is listed in `vendor/PATCHES.md` and sent to the owner. It is never edited silently.
3. **Test names carry ids.** Use `CA-xxx` for acceptance criteria and `SCF-xxx` for scaffold. Behaviour that has no CA uses `RF-xxx <behaviour>` and is listed in section 12 (D15) for a CA to be added.
4. **Fail-closed contract (owner §5).** For every mutating route:
   - Name its precondition and check it at the door when it can be queried.
   - Keep the atomic claim inside the transaction.
   - Answer 409 with zero mutation on a late conflict.
   - Prove it with a "row identical after failure" test.
5. **Resource safety (16 GB machine).**
   - During iteration, run only affected tests: `pnpm exec vitest related <changed files> --run`.
   - Lint changed files only: `pnpm exec eslint --cache <changed files>`.
   - Typecheck incrementally: `pnpm exec tsc --noEmit --incremental`.
   - Run full suites only at task close, with `--maxWorkers=50%`.
   - Never start a full suite when another is running. Check first with `ps aux | grep -E "vitest|jest|eslint|tsc|playwright" | grep -v grep`.
   - Do not start heavy commands if `~/Library/Logs/claude-memwatch.log` shows free memory < 20% or swap > 5 GB. Report it instead.
   - Stop the dev servers and watchers you started.
   - The upstream SPA suite (898 files) counts as a full suite.
6. **Language.** Code, comments and docs are in English. `docs/srs/SRS.md` is in Spanish. New UI copy owned by `apps/web` is in Spanish. The vendored SPA keeps its own locale system (no new keys, see D9).
7. **Commits.** Conventional commits, one work unit per commit, with tests and code together. Never add AI attribution or `Co-Authored-By`.
8. **Code is the source of truth.** Re-verify every upstream `file:line` this plan cites before relying on it. Line numbers drift.
9. **No real services in tests.** Google is behind the `IdentityProvider` port, with a fake adapter. Integration tests run against real local Supabase (Postgres, Auth, Storage) and fail loudly when env is missing. They are never skipped.

## 2. Verified findings that shape the plan

| # | Finding | Evidence | Consequence |
|---|---|---|---|
| F1 | 66 upstream test files import files outside `frontend/` (`../../../api/...`, `../../../catalogue/i18n`, `../../../scripts/...`, `../../../web/nginx.conf.template`, `../../../.github/workflows`). 39 more read native trees (`frontend/android`, `frontend/ios`, `frontend/garmin`) | grep over `frontend/**/*.test.*`; e.g. `src/lib/stage-media.test.js:11`, `src/lib/sw-lazy.test.js:77` | The vendored tree must keep upstream-relative layout `vendor/opengym/{frontend,api,catalogue,scripts,web,...}` and keep `frontend/android|ios|garmin` as inert test fixtures. This conflicts with ADR 0001 ("removed from the vendored tree") **[D6]** |
| F2 | Upstream SPA uses Vitest `^4.1.12` + happy-dom and an npm lockfile. The precedent root uses Vitest `^5.0.5` | `frontend/package.json:42-45`; mikotareas `package.json` | The SPA suite cannot be a project of the root Vitest 5 config. It runs as its own job with `npm ci` against the upstream lockfile (parity) **[D12]** |
| F3 | The SW refuses to cache redirected media: `realMedia = res.ok && !res.redirected && ...` | `frontend/public/sw.js:117-120` | A 302 to a signed URL (PD-03 as resolved) means media is never cached by the SW and never offline. Every view costs one function invocation and Storage egress **[D4]** |
| F4 | Vercel Functions: request body **4.5 MB**, response body **4.5 MB** (non-streamed). The 20 MiB beta needs the Pro 4 GB memory | [Vercel Functions limits](https://vercel.com/docs/functions/limitations) | Upstream 5 MB `MAX_BODY` (`api/server.js:140`) is unreachable. GET /api/data and the 409 body carry the whole state, so the state itself must stay < 4.5 MB **[D3]** |
| F5 | Supabase free: 500 MB DB, 1 GB storage, 50 MB max file, 5 GB egress + 5 GB cached egress, paused after 1 week of inactivity, no automatic backups, 2 free projects | [Supabase pricing](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing) | 215 MB / 13,108 files fits. Pausing and no backups are real risks for a family that may skip a week **[D5]** |
| F6 | Vercel Hobby: 1M invocations, 4 CPU-h, 360 GB-h, 100 GB fast data transfer, 10 GB fast origin transfer, 300 s max duration, 2 GB memory, 250 MB function bundle, cron once per day (±59 min), 100 deployments/day, 45 min build | [Hobby plan](https://vercel.com/docs/plans/hobby), [limits](https://vercel.com/docs/limits), [cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) | Comfortable (section 11). The SPA output (~25 MB i18n chunks) is static output, not function bundle; keep it out of function tracing |
| F7 | Supabase `signInWithOAuth` returns a Supabase `/authorize` URL carrying `code_challenge` (+ method). Google's `state`/`nonce` are owned by GoTrue, not by us | precedent `apps/web/modules/auth/adapters/supabase-google-identity.ts` | CA-008 "302 to the provider with S256, state, nonce" cannot be met literally **[D2]** |
| F8 | `P1` (hide the admin passkey) breaks `frontend/src/views/Login.oidc.test.jsx:75-80`. Renaming SW caches breaks `sw.test.js:25`, `sw-media.test.js:14-15`, `sw-lazy.test.js:81`, `push.test.js:232,238`. Hiding rows touches `Settings.passkeys.test.jsx` and `OidcAccount.test.jsx` | grep | Patches are gated behind a build flag `VITE_MIKOGYM=1`, so upstream tests run unchanged **[D7]**. Cache rename **[D8]** |
| F9 | The Spanish SPA renders "Iniciar sesión con Google" (`frontend/src/locales/es.js:4754`, `Login.jsx:91`), but CA-052 says "Continuar con Google" | grep | **[D9]** |
| F10 | `commitState` stores `_rev = cur+2` after a stamp put-back but answers `rev: cur+1`. GET answers the stored `_rev` | `api/server.js:549-557, 583`; GET /api/data answers at `api/server.js:3139`; `validatePut` logic at `api/server.js:3181-3204`; `NO_LEAK` at `api/oidc/routes.js:63-64` | `profile_state.rev` (int) and `profile_state.wid` (text, null) are columns written in the same UPDATE as the state text, from the committed `_rev` and `_wid` (never a jsonb generated column, see §3.6), so they cannot drift from the document and `/api/data/rev` never reads the state text [A-04/B-01] [RA-01/RB-01] |
| F11 | `sync-stamps.js` has no imports and exports `stampPut(cur, next, {overRead, stamped, now, report})` | `api/sync-stamps.js:589` | Reused byte-identical from `vendor/opengym/api/sync-stamps.js`, with a hash guard test |
| F12 | The SPA dev server already proxies `/api` to `API_TARGET` and media to `MEDIA_TARGET` | `frontend/vite.config.js` (server.proxy) | Dev coexistence needs no patch (section 3) |
| F13 | The SPA toasts any 413 on push once per streak | `frontend/src/store/useStore.js:923-927` | Our own 413 reaches the user (D3 mitigation) |

## 3. Architecture decisions taken by the planner (repo precedent; no owner input needed)

1. **Layout** (mirrors mikotareas, with the vendored tree added):
   ```
   apps/web/                 Next 16 App Router: app/api/**/route.ts, modules/<feature>/{application,adapters,http,ports.ts,testing}
   packages/domain/src/      pure TS: allow-list, naming, csrf, sync-contract (validate, commitState with injected stampPut/wid)
   vendor/opengym/           upstream subset at upstream-relative paths [D6]; vendor/PATCHES.md; vendor/UPSTREAM.md; vendor/upstream-manifest.json
   supabase/                 config.toml, migrations/
   scripts/                  build-spa.mjs, verify-vendor.mjs, upload-media.mjs
   tests/{integration,e2e,support,scripts}/
   ```
2. **SPA build and serving.**
   - `pnpm build:spa` runs `npm --prefix vendor/opengym/frontend run build -- --outDir <repo>/.spa-dist --emptyOutDir` with `VITE_MIKOGYM=1` (`--emptyOutDir` is required because the outDir is outside the Vite root, otherwise stale assets survive; [B-12]).
   - `scripts/build-spa.mjs` then copies `.spa-dist/*` into `apps/web/public/`, which is git-ignored apart from `.gitkeep`.
   - `next.config.ts` has a `beforeFiles` rewrite of `/` to `/index.html`. Static, no function.
   - `app/[...path]/route.ts` answers 302 `/` with the query string kept (CA-053). Next resolves public files before dynamic routes, so only non-files get there. This is the upstream `try_files ... @root` behaviour (`web/nginx.conf.template:164-176`).
   - `app/api/[...path]/route.ts` answers `404 {error:'not found'}` for every method (`api/server.js:3730`).
   - Relative `api/...` calls resolve to `/api/...` because the SPA is served at `/` (`frontend/src/lib/app-base.js`). Hash routing is untouched.
   - `headers()`:
     - `/assets/*`: `public, max-age=31536000, immutable`.
     - `index.html`, `sw.js`, `manifest.json`: `no-cache, must-revalidate`.
     - Every route: the upstream security headers and CSP (`web/Dockerfile:121`), with `img-src`/`media-src` widened only if D4 chooses 302.
   - Why this beats a catch-all page that reads index.html: no function invocation per boot, the SPA is never traced into a function bundle (250 MB cap), and the cache rules match upstream nginx.
3. **Dev coexistence.**
   - `pnpm dev`: build the SPA once, then `next dev -H 127.0.0.1 -p 3003` with `ORIGIN=http://127.0.0.1:3003`. Prod-like.
   - `pnpm dev:spa`: `next dev` on 3003 plus `vite` on 5173, with `API_TARGET=http://127.0.0.1:3003` and `MEDIA_TARGET=http://127.0.0.1:3003` (upstream proxy). The `dev:spa` script also sets `API_ORIGIN=$ORIGIN` ([B-12]). Set `ORIGIN=http://127.0.0.1:5173` so the OIDC callback, the cookies and CSRF bind to the page origin. CSRF passes through `Sec-Fetch-Site: same-origin` (`api/server.js:902-904` behaviour).
   - Both callback URLs are in `supabase/config.toml` `additional_redirect_urls`.
4. **Package managers.** pnpm workspace = `apps/*`, `packages/*`. `vendor/opengym/frontend` stays an npm project on the upstream `package-lock.json` (`npm ci`) for exact parity with the versions the 898 tests were written against **[D12]**.
5. **Server reuse of upstream JS.** `apps/web/modules/sync/stamp.ts` imports `../../../../vendor/opengym/api/sync-stamps.js` (`allowJs` off, typed through a `sync-stamps.d.ts`). The domain `commitState` receives `stampPut` and `newWid` as injected inputs, so the domain stays pure and deterministic (precedent lint rules: no `Math.random`, no `Date.now`).
6. **Data model** (migration `0001`; additions beyond SRS 6.2 flagged in D11):
   - `profiles(id text pk check (id ~ '^[A-Za-z0-9_-]{16}$'), name text not null, name_key text not null unique, google_sub text not null unique, auth_user_id uuid unique null, created_at timestamptz not null default now())`
   - `profile_state(profile_id text pk references profiles on delete cascade, state text not null, rev int not null default 0, wid text null, updated_at timestamptz not null default now())`. **[A-04/B-01]** `state` is `text`: the exact JSON text as written, like upstream (`api/server.js:564-566`), so key order and bytes are preserved and `\u0000` inside a JSON string survives (jsonb would reject it and reorder keys). `rev` is a plain `int` column and `wid` a plain `text` column (null when the document has no `_wid`), both written in the SAME UPDATE as `state`, from the committed `_rev` and `_wid`. No jsonb generated column. **[RA-01/RB-01]** `GET /api/data/rev` selects only `rev, wid` and never `state`, so the 30-second poll never reads a multi-megabyte text (upstream avoids parsing the document for this poll, `api/server.js:3144-3151`).
   - `app_sessions(token_hash bytea pk, profile_id text not null references profiles on delete cascade, admitted_email text not null, provider_auth_at timestamptz not null, created_at, expires_at timestamptz not null, revoked_at timestamptz null)`, index on `profile_id`. **[A-01/B-02, D10]** `admitted_email` is set at the callback from the verified Google identity (lower-cased); session `resolve` returns null when that e-mail is no longer in the current `ALLOWED_EMAILS`, and the callback/resolve paths that refuse an identity also set `revoked_at` so a later re-add does not revive the session [RA-05]. An env change needs a Vercel redeploy to take effect.
   - `oidc_flows(state_hash bytea pk, binding_hash bytea not null, client_hash bytea not null, mode text check (mode in ('web','reauth')), profile_id text null references profiles on delete cascade, created_at, expires_at, used_at null)`
   - `keepalive(id int primary key default 1 check (id = 1), touched_at timestamptz not null default now(), last_backup_at timestamptz null)` with one seeded row. **[A-02/B-03]** Target of the daily keep-alive touch and of the backup-age check (T5.4). Defined in migration `0001` (T0.5).
- RLS enabled on all tables (including `keepalive`), no policies, `revoke all ... from anon, authenticated`.
7. **Fail-closed design per mutating route** (owner design gate):

| Route | Precondition | Checked at the door | Atomic claim | Late conflict |
|---|---|---|---|---|
| `PUT /api/data` | `baseRev`/`baseWid` equal stored | advisory read (optional) | one tx: `select ... from profiles where id=$1 for update` FIRST (the lock, serializes first writes on a missing row), then read `profile_state`, compare, write [RA-03] | 409 `{error:'conflict', rev, state}`, zero mutation |
| `GET /api/oidc/callback` | flow exists, unused, unexpired, binding matches; allow-listed; same subject (reauth) | flow lookup | `update oidc_flows set used_at=now() where state_hash=$1 and binding_hash=$2 and used_at is null and expires_at>now() returning *`; profile upsert + session insert in one tx; `name_key` unique + retry | `state` / `group` / `wrong-account` redirect, no session, no profile |
| `POST /api/logout`, `/logout/all` | session (all) | session resolve | single `update ... where revoked_at is null` | idempotent |
| `POST /api/account/delete` | session, name, reauth < 5 min | all three, in SRS order | tx: `select profile for update`, re-verify reauth stamp, call Supabase admin delete (404 tolerated), delete rows, commit; on admin failure roll back, 503 | 401 if the profile vanished, zero mutation |
| `GET /api/oidc/start` | mode valid; session (reauth) | yes | one insert | n/a |

## 4. Phase P0: scaffold (bootstrap phase 2)

### T0.1 Root workspace and toolchain
- **Requirements:** RNF-009, RNF-006 (env names only), ADR 0001, ADR 0007.
- **Files:**
  - Root: `package.json` (pnpm@10.26.1, node >=24; scripts `dev`, `dev:spa`, `build:spa`, `build`, `typecheck`, `lint`, `format:check`, `test:unit`, `test:integration`, `test:spa`, `test:e2e`, `db:start`, `db:reset`, `prepare`), `pnpm-workspace.yaml`, `.nvmrc` (24), `tsconfig.base.json`, `tsconfig.json`, `.editorconfig`, `.prettierrc.json`, `.prettierignore` (vendor/**), `eslint.config.mjs` (copy of the precedent: domain purity + determinism rules; `vendor/**` ignored), `lint-staged.config.mjs`, `.gitignore` (`apps/web/public/*` except `.gitkeep`, `.spa-dist`, `.env*` except `.env.example`), `.env.example` (names only: `DATABASE_URL`, `ORIGIN`, `ALLOWED_EMAILS`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `MEDIA_BUCKET`, `AUTH_IDENTITY_PROVIDER`).
  - `.claude/dod.json` `{"test_gate": true}`, `AGENTS.md` (precedent rules adapted: no tenant rule; profile scoping rule), `CLAUDE.md` (`@AGENTS.md`), `README.md`.
  - `packages/domain/{package.json,tsconfig.json,src/index.ts}`.
  - `simple-git-hooks` pre-commit: `pnpm exec lint-staged && pnpm typecheck && pnpm exec vitest related --run --project unit $(git diff --cached --name-only)`. The precedent runs the full unit suite; affected-only follows the resource rule.
- **Tests:**
  ```
  describe("SCF-001 domain package")
    it("SCF-001 exports a pure module importable from the unit project")
  describe("SCF-002 domain purity lint")
    it("SCF-002 rejects an import of next, react, postgres or server-only in packages/domain")
    it("SCF-002 rejects Math.random and Date.now in packages/domain")
  ```
  `SCF-002` uses the ESLint Node API on fixture strings (`tests/scripts/domain-lint.test.ts`).
- **Seam:** unit (module export; ESLint API).
- **Verify:** `pnpm exec vitest run --project unit packages/domain tests/scripts/domain-lint.test.ts && pnpm typecheck && pnpm lint`
- **Done:** RED then GREEN pasted; `pnpm install --frozen-lockfile` clean.

### T0.2 Vendor upstream at the pinned commit and establish the SPA baseline
- **Requirements:** CA-057 (baseline), CA-058, RNF-010, RNF-011, ADR 0002, ADR 0009. **[D6]**
- **Files:**
  - `vendor/opengym/**`: copied from upstream `e4a68a94`, keeping relative layout.
  - Include list (starting set; widen only when the baseline proves a path is needed): `frontend/` (whole, incl. `android/ ios/ garmin/ resources/` as inert fixtures), `api/` (whole, needed by tests and `sync-stamps.js`, never deployed), `catalogue/i18n`, `catalogue/browse`, `scripts/`, `web/nginx.conf.template`, `website/.well-known`, `mcp/src`, `.github/workflows/ios.yml` (inert at this depth), `LICENSE`, `NOTICE.md`.
  - Exclude: `catalogue/media` (goes to Storage, P4), `catalogue/exercises` (unless the baseline needs it), `helm/`, `kubernetes/`, `cloudflare/`, `fastlane/`, `watch-zepp/`, `website/` (rest).
  - Root `LICENSE` (AGPL-3.0, upstream copy), root `NOTICE.md` (upstream copy plus a mikogym section).
  - `vendor/UPSTREAM.md` (commit, date, include/exclude list, baseline numbers).
  - `vendor/PATCHES.md` (header, the gating rule from D7, an empty patch table, an "Added files" table).
  - `vendor/upstream-manifest.json` (sha256 per vendored file) and `scripts/verify-vendor.mjs`.
- **Tests:**
  ```
  describe("SCF-010 vendor integrity (scripts/verify-vendor.mjs)")
    it("SCF-010 passes when every vendored file matches the manifest or is listed in PATCHES.md")
    it("SCF-010 fails naming the file when an unlisted vendored file differs")
    it("SCF-010 fails when an added file is not in the PATCHES.md Added files table")
  describe("SCF-011 sync-stamps reuse")
    it("SCF-011 vendor/opengym/api/sync-stamps.js is byte-identical to upstream e4a68a94")
  describe("RF-008 licensing")
    it("CA-058 LICENSE is AGPL-3.0, NOTICE.md and upstream copyright notices are present")
  ```
- **Baseline procedure:** run in order, never in parallel.
  1. In the clean clone: `npm ci --prefix frontend && npm --prefix frontend exec -- vitest run --maxWorkers=50% --reporter=json --outputFile=<scratch>/baseline-clone.json`.
  2. The same in `vendor/opengym/frontend` (output `baseline-vendor.json`).
  3. The pass/fail sets must be identical. Record the counts in `vendor/UPSTREAM.md`.
  4. A test that fails in the clean clone is pre-existing. Report it to the owner and never edit it.
  5. A test that fails only in the vendored copy is a missing path. Restore the path and never edit the test.
- **Seam:** unit (script over temp trees); upstream suite (Vitest 4, happy-dom).
- **Verify:** `pnpm exec vitest run --project unit tests/scripts/verify-vendor.test.ts tests/scripts/licensing.test.ts && node scripts/verify-vendor.mjs && pnpm test:spa`
- **Done:** baseline sets identical; the counts and the 898-file total recorded.

### T0.3 apps/web skeleton and SPA serving
- **Requirements:** CA-053, RF-008 (serving), contract section 1 (unknown route 404, `Cache-Control: no-store`), `/api/health`.
- **Files:**
  - `apps/web/{package.json,tsconfig.json,next.config.ts,instrumentation.ts}`, `apps/web/app/layout.tsx` (minimal, unused by the SPA).
  - `apps/web/app/[...path]/route.ts`, `apps/web/app/api/[...path]/route.ts`, `apps/web/app/api/health/route.ts`.
  - `apps/web/modules/shared/{config.ts,http-json.ts}`.
  - `scripts/build-spa.mjs`, `tests/support/server-only-stub.ts`.
- **Tests:**
  ```
  describe("RF-008 catch-all for non-file paths")
    it("CA-053 answers 302 Location / for /foo/bar")
    it("CA-053 keeps the query string on the redirect")
  describe("RF-005 unknown api route")
    it("RF-005 answers 404 {error:'not found'} with Cache-Control no-store for every method")
  describe("RF-003 health")
    it("RF-003 GET /api/health answers 200 {ok:true}")
  describe("SCF-020 build-spa")
    it("SCF-020 copies index.html, sw.js (stamped, no __BUILD__) and assets into apps/web/public")
    it("SCF-020 refuses to run when VITE_MIKOGYM is not 1")
  describe("SCF-021 config")
    it("SCF-021 fails fast naming the missing variable (DATABASE_URL, ORIGIN)")
    it("SCF-021 refuses an http ORIGIN that is not loopback")
  ```
- **Seam:** unit (route handlers called with `Request`); script test on a fixture dist.
- **Verify:** `pnpm exec vitest run --project unit apps/web/app apps/web/modules/shared tests/scripts/build-spa.test.ts`
- **Done:** `pnpm build` produces a Next build serving `/` from `public/index.html`.

### T0.4 Test runners: Vitest projects, Playwright WebKit iPhone, coverage
- **Requirements:** RNF-004, RNF-009, ADR 0007, CA-057 runner.
- **Files:**
  - `vitest.config.mts`: precedent projects `unit` and `integration` (`fileParallelism:false`, global setup), coverage v8 on `packages/domain/src` and `apps/web/modules`.
  - `playwright.config.ts`: `devices["iPhone 15"]`, workers 1. `webServer` runs `pnpm build && pnpm start:e2e` on `127.0.0.1:3103` with `AUTH_IDENTITY_PROVIDER=fake`, `ORIGIN=http://127.0.0.1:3103`, `ALLOWED_EMAILS=ana@e2e.test,beto@e2e.test`, `DATABASE_URL` local.
  - Root script `test:spa` = `cd vendor/opengym/frontend && npm exec -- vitest run --maxWorkers=50% && npm run check:native-localizations`. `cd` is required: `npm --prefix <dir> exec` keeps the caller's cwd, so vitest would load the root `vitest.config.mts` instead of the SPA config (first CI run 46013725836 failed this way).
  - `tests/e2e/smoke.spec.ts`.
- **Tests:**
  ```
  describe("SCF-030 e2e shell")
    it("SCF-030 iPhone WebKit loads / and the SPA boot calls GET /api/config")
  ```
- **Seam:** e2e (Playwright WebKit iPhone 15).
- **Verify:** `pnpm exec playwright test tests/e2e/smoke.spec.ts`
- **Done:** one placeholder per runner green (unit SCF-001, integration SCF-040 from T0.5, e2e SCF-030, spa baseline).

### T0.5 Supabase init and first migration
- **Requirements:** RNF-005, RNF-006, INT-001, ADR 0003. **[D11]** **[RB3-04/RA3-06]**
- **Files:**
  - `supabase/config.toml`:
    - Ports 556xx (api 55621, db 55622, shadow 55620, studio 55623, smtp 55624, pooler 55629), so they never collide with mikotareas 554xx. **[A-07/B-08]** `[db.pooler] enabled = true`, `port = 55629`, `pool_mode = "transaction"` (the mikotareas precedent ships it `enabled = false` at port 55429, `supabase/config.toml:44-50`; mikogym turns it on so the concurrency files can run through Supavisor). `db:start` must not exclude the pooler.
    - `[auth] site_url = "http://127.0.0.1:3003"`. `additional_redirect_urls` covers 3003, 3103 and 5173 `/api/oidc/callback` (plus the query form, see D2).
    - `[auth.external.google] enabled = true`, with `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID|SECRET)` and dummy values in CI as in the precedent. Signup through other providers is disabled.
    - `[storage] enabled = true`.
  - `supabase/migrations/20261127000000_profiles_state_sessions_flows.sql` (section 3, item 6), including `app_sessions.admitted_email` and the `keepalive` table with its seeded row.
  - `tests/integration/support/{env.ts,db.ts,global-setup.ts,fixtures.ts,concurrency.ts}`, ported from the precedent. **[RB-05]** `env.ts` exposes `pooledDatabaseUrl()`, which THROWS naming `DATABASE_URL_POOLED` when it is missing (never falls back to `DATABASE_URL`, never skips); `DATABASE_URL_POOLED` is the local Supavisor URL (port 55629, transaction mode, `prepare:false`). **[RB3-04/RA3-06]** It is built explicitly from the local db password and port 55629 (never from a pooler URL in `supabase status -o env`, which is not relied on). `pooledDatabaseUrl()` also asserts the URL targets port 55629 and THROWS otherwise.
  - `db:start` = `supabase start -x analytics,edge-runtime,imgproxy,inbucket,realtime,studio,vector`. Storage stays on because P4 needs it.
- **Tests:**
  ```
  describe("SCF-040 integration env")
    it("SCF-040 fails loudly when DATABASE_URL is missing (never skips)")
    it("SCF-040 pooledDatabaseUrl() throws naming DATABASE_URL_POOLED when it is missing (never skips, never falls back)")   // [RB-05]
    it("RNF pooledDatabaseUrl throws when DATABASE_URL_POOLED does not target port 55629")   // [RB3-04/RA3-06]
  describe("RNF-005 database lockdown")
    it("RNF-005 every public table has RLS enabled and zero policies")
    it("RNF-005 anon and authenticated roles can neither select nor write any table")
  describe("RNF-006 session secrecy schema")
    it("RNF-006 app_sessions has no column that can hold a raw token (token_hash bytea, 32 bytes)")
  describe("RF-005 schema")
    it("CA-041 profile_state.state is text and rev is an int column (no generated column, no jsonb)")   // retargeted by [A-04/B-01]; stricter, see section 15
    it("CA-041 rev equals the _rev of the stored state text after every repository write (same UPDATE)")
    it("CA-041 profile_state.wid is a text null column and equals the _wid of the stored state text after every repository write (same UPDATE)")   // [RA-01/RB-01], CA-086
    it("RNF-006 app_sessions.admitted_email is text not null")   // [A-01/B-02]
    it("RF-005 keepalive has exactly one seeded row (id=1) with RLS enabled and zero policies")   // [A-02/B-03]
  ```
- **Seam:** integration (real local Postgres via the Supabase CLI).
- **Verify:** `pnpm db:start && pnpm db:reset && pnpm exec vitest run --project integration tests/integration/schema.int.test.ts`
- **Pooler run [A-07/B-08] [RB-05]:** the concurrency integration files (CA-024 naming race in T1.6, CA-033 in T1.8) run once through the local Supavisor pooler (port 55629, transaction mode, `prepare:false`) via `DATABASE_URL_POOLED`. **[RB3-04/RA3-06]** Any test that claims to run "through the pooler" MUST obtain its connection via `pooledDatabaseUrl()` and carries the tag `@pooled` in its title; the direct run excludes `@pooled` tests (`-t '^(?!.*@pooled)'`) and ONLY the pooled run (`-t '@pooled'`) counts as pooler evidence (support helper `tests/integration/support/env.ts`, which throws when it is missing). CI builds `DATABASE_URL_POOLED` and REQUIRES the pooled run (T0.6). Fallback if the local pooler cannot start on the dev machine: state the fallback explicitly in the Done note and run the same files in CI, where the pooler is started by `supabase start`; the CI run is mandatory and never skipped silently. Advisory locks are `pg_advisory_xact_lock` only (never session-level), so they stay correct behind a transaction pooler.
- **Done:** migration applies from zero; tests green.

### T0.6 CI pipeline
- **Requirements:** INT-006, RNF-009, CA-057. **[RB3-04/RA3-06]**
- **Files:** `.github/workflows/ci.yml`.
  - Job `verify` (precedent order): checkout, pnpm, node from `.nvmrc`, `pnpm install --frozen-lockfile`, typecheck, lint, test:unit (upload coverage), supabase/setup-cli, `db:start` with dummy Google env, export `supabase status -o env`, test:integration, **[RB3-04/RA3-06]** derive `DATABASE_URL_POOLED` BEFORE the first integration run, built explicitly from the local db password and port 55629 (`postgresql://postgres.pooler-dev:<password>@127.0.0.1:55629/postgres` (Supavisor routes by the tenant suffix; plain `postgres` is refused with ENOIDENTIFIER), transaction mode, `prepare:false`; the step does not rely on `supabase status -o env` exposing a pooler URL) and export it **[RB-05]**; the direct `test:integration` run excludes `@pooled` tests; then run the `@pooled` tests of the CA-024 and CA-033 files through it (`pnpm exec vitest run --project integration -t '@pooled' tests/integration/oidc-callback.int.test.ts tests/integration/data-concurrency.int.test.ts`; the step fails when the variable is empty or `pooledDatabaseUrl()` throws), Playwright WebKit install, `npm ci --prefix vendor/opengym/frontend` (the e2e build needs it), test:e2e.
  - Job `spa-suite`, in parallel and required: `npm ci --prefix vendor/opengym/frontend`, `pnpm test:spa`, `node scripts/verify-vendor.mjs`.
- **Tests:** CI itself; no new test file.
- **Seam:** CI.
- **Verify:** push the branch; `gh run watch` shows both jobs green; confirm by refs after push (`git fetch && git rev-parse origin/main HEAD`).
- **Done (P0 GATE):** CI green on `main` of the public repo. Needs owner authorization A1 (section 13).

### T0.7 SRS 0.2 amendment   [A-14]
- **Requirements:** D2, D3, D4, D9, D8, D10, D14, D15; reconciles SRS with this plan before T1.5.
- **Files:** `docs/srs/SRS.md` (0.1 to 0.2), `tests/scripts/srs-amendment.test.ts`.
- **Amendments:**
  - CA-008 reworded: no `nonce`; Supabase owns Google's `state`/nonce and PKCE; asserts the authorize URL with `code_challenge_method` S256 (case-insensitive), our app `state`, the flow cookie.
  - CA-052 wording "Iniciar sesión con Google" (D9). CA-054 without SW cache names (D8).
  - RNF-002 and RNF-008: 4,000,000-byte cap (D3); the 4 MB test becomes 3,900,000 bytes [RA-07].
  - PD-03 amended to a same-origin, session-checked media proxy (D4).
  - Reauth uses `prompt=select_account` (A-05), recorded as weaker than upstream `max_age`/`auth_time`: it proves the browser can still complete a Google sign-in as the same subject, not a fresh password entry.
  - New CAs (provisional numbering, finalized at the gate): CA-070 media 401 without a session (D14); CA-071 D10 revocation (removed e-mail loses `/api/me`, `/api/data`, `/api/data/rev`, `/api/config` signed_in); CA-072 stored-size 413 with zero mutation; CA-073 per-address throttle; CA-074 first-write race on a missing row (baseRev 0): one 200, one 409; CA-075 media Range request answers 206; CA-076 identity discard tolerates 404; CA-077 reauth callback guards (session still valid for `flow.uid`, allow-list re-checked); CA-078 callback claims the flow before reading `error`; CA-079 provider failure `oidc-error=provider`; CA-080 exchange failure `oidc-error=token`; CA-081 `/api/health`; CA-082 database down answers 503; CA-083 unknown `/api` route 404 (D15); CA-084 encrypted backup restore drill; CA-085 keepalive refuses without the cron secret; **[round 2]** CA-086 `/api/data/rev` reads only `rev, wid` (never the state text) and `wid` always equals the stored `_wid`; CA-087 reauth callback admits the FRESH Google identity (verified e-mail on the allow-list) or mints no session (`group`); CA-088 throttle address normalization (IPv4-mapped IPv6 counts as its IPv4, IPv6 counts by /64); CA-089 a flood of flows never refuses a start from a fresh address (pruning, no refusing row cap); CA-090 an identity refused as `group`, or a session dropped because its e-mail left the list, has its sessions revoked and a later re-add does not revive them; CA-091 a null `last_backup_at` is stale.
- **Tests:**
  ```
  describe("SRS-001 SRS 0.2 amendment (tests/scripts/srs-amendment.test.ts)")
    it("SRS-001 version header reads 0.2 and CA-070..CA-091 each have a Given/When/Then")
    it("SRS-001 CA-008 contains no nonce; CA-052 says 'Iniciar sesión con Google'; CA-054 has no SW cache names")
    it("SRS-001 RNF-002 and RNF-008 state 4,000,000 bytes and the SRS 0.2 text says 3,900,000 bytes (never '3.9 MB'); PD-03 states same-origin session-checked proxy")
    it("SRS-001 the reauth requirement states prompt=select_account")
    it("SRS-001 every CA id in SRS 0.2 appears in plan section 10")
  ```
- **Seam:** unit (script over the markdown files).
- **Verify:** `pnpm exec vitest run --project unit tests/scripts/srs-amendment.test.ts`
- **Done (SRS 0.2 GATE):** green; owner approves SRS 0.2 here. T1.5 and later tasks do not start before this gate.

## 5. Phase P1: walking skeleton CU-001

### T1.1 Domain: allow-list, naming, CSRF decision
- **Requirements:** RF-001 (CA-003, CA-004), RF-004 (CA-023, CA-024, CA-025), RF-010 (CA-063..CA-067). **[D1]**
- **Files:** `packages/domain/src/auth/{allow-list.ts,naming.ts}`, `packages/domain/src/http/csrf.ts`, plus tests.
- **Rules:**
  - `parseAllowList(raw)`: comma-separated, trimmed, lower-cased, max 4. More than 4 fails at config parse.
  - `admits(identity, list)` = `emailVerified === true && list.has(email.trim().toLowerCase())`.
  - `nameFor(claims, taken)` mirrors `api/oidc/accounts.js:66-73`, with `nameKey` from `api/password.js` (re-verify the fold rules).
  - `csrfDecision({method, secFetchSite, origin}, ORIGIN)` mirrors `api/server.js:885-910` minus the Bearer branch.
- **Tests:**
  ```
  describe("RF-001 allow-list")
    it("CA-003 admits a listed e-mail regardless of letter case")
    it("CA-004 denies a listed e-mail when email_verified is false or missing")
    it("RF-001 denies an e-mail that is not listed")
    it("RF-001 refuses a list with more than 4 addresses at config parse")
  describe("RF-004 initial profile name")
    it("CA-023 takes the first non-blank of name, preferred_username, nickname, e-mail local part")
    it("CA-023 falls back to Lifter")
    it("CA-024 appends ' 2' then ' 3' on a case/accent-folded collision")
    it("CA-025 strips control characters and trims to 36 characters")
  describe("RF-010 CSRF decision")
    it("CA-063 refuses Sec-Fetch-Site cross-site")
    it("CA-064 refuses Sec-Fetch-Site same-site")
    it("CA-065 accepts Sec-Fetch-Site same-origin and none")
    it("CA-066 refuses a foreign Origin when Sec-Fetch-Site is absent, ignoring trailing slashes")
    it("CA-067 accepts a request with neither Sec-Fetch-Site nor Origin")   // [D1] may flip this expectation
    it("RF-010 always accepts GET, HEAD and OPTIONS")
  ```
- **Seam:** unit (pure functions).
- **Verify:** `pnpm exec vitest run --project unit packages/domain/src/auth packages/domain/src/http`
- **Done:** RED/GREEN pasted; domain lint clean.

### T1.2 Domain: sync contract (validate + commitState)
- **Requirements:** RF-005 (CA-029, CA-030, CA-034..CA-041).
- **Files:** `packages/domain/src/sync/{validate-put.ts,commit-state.ts,for-client.ts}`, plus tests.
- **Rules:**
  - `validatePut(body)` follows `api/server.js:3181-3204` (`state required` / `invalid state` / `records()` drop).
  - `commitState(cur, state, {overRead, stamped}, {stampPut, newWid})` follows `api/server.js:530-584`. It returns `{status, body, stored}` and does no IO.
  - `forClient` follows `api/server.js:274-278`.
  - The tests use the real vendored `stampPut` (allowed in test files).
- **Tests:**
  ```
  describe("RF-005 PUT body validation")
    it("CA-034 refuses {} and {_rev:5} as state with 400 state required")
    it("CA-035 refuses workouts or routines that are neither array nor null with 400 invalid state")
    it("CA-035 refuses an array state with 400 invalid state")
    it("CA-036 drops non-object entries from workouts and routines and keeps the rest")
  describe("RF-005 commitState")
    it("CA-029 first write answers {ok:true, ts, rev:1, wid} and ts echoes the client _ts or null")
    it("CA-030 a write over the current rev advances rev by 1 and changes _wid (16 hex chars)")
    it("CA-037 removes state.active before storing")
    it("CA-038 keeps the stored resetAt and resetIds when the stored resetAt is newer")
    it("CA-039 keeps only the last 50 ancestors in _wids")
    it("CA-041 stores _rev = cur+2 and answers rev cur+1 when stampPut put content back for a non-stamping writer")
    it("RF-005 answers 400 invalid state when stampPut throws RangeError")
  describe("RF-005 forClient")
    it("CA-040 strips _unstamped and _prior from a served document")
  ```
- **Seam:** unit.
- **Verify:** `pnpm exec vitest run --project unit packages/domain/src/sync`
- **Done:** parity with upstream behaviour proven by tests that cite `server.js` lines in comments.

### T1.3 Web HTTP edge: JSON, body cap, CSRF guard, route wrapper
- **Requirements:** RF-010 (CA-063..CA-069), contract section 1. **[D3]**
- **Files:** `apps/web/modules/shared/{http-json.ts,read-json-body.ts,csrf-guard.ts,route.ts}`, plus tests.
- **Rules:**
  - Every response is JSON with `Cache-Control: no-store`.
  - `readJsonBody(request, MAX_BODY)` checks `Content-Length` at the door, then counts the stream and aborts past the cap (413 `body too large`).
  - Empty body gives `{}`. A non-JSON content type gives 415. Bad JSON or a non-object gives 400 `invalid json`.
  - `withMutation(handler)` runs the CSRF guard before the handler, so a refused request never reaches it (403 body exactly as the contract).
- **Tests:**
  ```
  describe("RF-010 CSRF guard on mutating routes")
    it("CA-063 PUT with Sec-Fetch-Site cross-site answers 403 origin-mismatch with expected ORIGIN and never calls the handler")
    it("CA-064 POST with Sec-Fetch-Site same-site answers 403 and never calls the handler")
    it("CA-065 same-origin and none reach the handler")
    it("CA-066 foreign Origin without Sec-Fetch-Site answers 403")
    it("CA-067 neither header reaches the handler")
  describe("RF-010 body rules")
    it("CA-068 text/plain body answers 415 content-type must be application/json")
    it("RF-010 malformed JSON, null, array or scalar answers 400 invalid json")
    it("CA-069 a body over MAX_BODY answers 413 body too large without reading it whole")
    it("CA-069 a Content-Length over MAX_BODY answers 413 before reading")
  ```
- **Seam:** unit (handlers with `Request`). CA-069 "nothing changes" is proven in T1.8 (integration).
- **Verify:** `pnpm exec vitest run --project unit apps/web/modules/shared`
- **Done:** all CSRF/body tests green.

### T1.4 Sessions: token, cookie, store, per-request resolve
- **Requirements:** RF-002 (CA-010, CA-011, CA-012, CA-015, CA-016, CA-071, CA-090), RNF-006. **[RA3-03]**
- **Files:** `apps/web/modules/session/{session-token.ts,session-cookie.ts,ports.ts,application/resolve.ts,adapters/postgres-session-store.ts,testing/in-memory.ts}`.
- **Pattern:** precedent `modules/auth/session-token.ts`, `session-cookie.ts`, `adapters/postgres-session-store.ts`.
- **Names:** `__Host-gymsid` on https, `gymsid` on http. Max-Age 7776000.
- **D10 [A-01/B-02]:** `resolve(token, allowList)` joins `app_sessions.admitted_email` against the current `ALLOWED_EMAILS` list on every call and returns null when it is no longer listed. **[RA-05] [RA3-03]** Revocation must not depend on resolving a session of the same profile. When `resolve` drops a session because its `admitted_email` is unlisted, it runs a GLOBAL statement `update app_sessions set revoked_at = now() where revoked_at is null and lower(admitted_email) <> all($currentListLowercased)` (best-effort: a failed update still returns null, fail closed), so every session of a removed e-mail is revoked as soon as ANY session is refused, including sessions that never resolve again, and re-adding the e-mail later never revives them (upstream revokes a refused identity's sessions, `api/oidc/routes.js:239`). Sessions admitted under a still-listed e-mail (CA-005, including other sessions of the same profile) are untouched by the statement and stay valid. A cold-start sweep is optional and not planned. The HTTP-level assertions (`/api/me`, `/api/data`, `/api/data/rev`, `/api/config`) are authored in T1.7 and T1.8, where those routes first exist; T1.4 owns the resolve-level tests below.
- **Cookie reader:** `readSingleCookie` returns `undefined` when two different values share the name (`api/server.js:743-760`).
- **Tests:**
  ```
  describe("RF-002 session cookie")
    it("CA-010 serializes __Host-gymsid=<token>; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax on https")
    it("CA-016 uses gymsid without Secure on an http loopback ORIGIN")
    it("CA-015 treats two different values under one cookie name as no session")
    it("RF-002 clearing cookies use Max-Age=0 for both names with the same attributes")
  describe("RF-002 session store (integration)")
    it("CA-010 stores only the 32-byte SHA-256 of the token, never the token")
    it("CA-011 a revoked or expired session resolves to null")
    it("CA-012 a session whose profile was deleted resolves to null")
    it("RF-002 resolve reads the store on every call (no cache)")
    it("CA-071 resolve returns null when admitted_email is no longer in the current allow-list (list passed per call)")
    it("CA-071 resolve matches admitted_email case-insensitively against the list")
    it("CA-090 re-adding a removed email does not revive a session that was refused (resolve returned null once, revoked_at is set, a later resolve with the e-mail listed again still returns null)")   // [RA-05]
    it("CA-090 a session of the same profile admitted under another still-listed e-mail survives the revocation")
    it("CA-090 a never-resolved session of a removed e-mail is revoked when any other profile's session is refused")   // [RA3-03]
  ```
  The HTTP-level CA-011/CA-012 assertions are in T1.7 (`/api/me`) and T1.8 (`/api/data`) [A-13/B-11].
- **Seam:** unit (cookie); integration (store against local Postgres).
- **Verify:** `pnpm exec vitest run --project unit apps/web/modules/session && pnpm exec vitest run --project integration tests/integration/session-store.int.test.ts`
- **Done:** green; no raw token in any table (asserted).

### T1.5 Identity port, adapters, flow store, GET /api/oidc/start
- **Requirements:** RF-001 (CA-008, CA-009, CA-073, CA-088, CA-089), RF-001 `throttled`/`provider`. **[D2]** **[A-05]** **[A-06/B-04]** **[RA-06/RB-03]** **[RB3-01]** **[RB3-02/RA3-01]** **[RA3-02]**
- **Files:**
  - `apps/web/modules/auth/{ports.ts,adapters/supabase-google-identity.ts,adapters/fake-identity.ts,adapters/select-identity-provider.ts,adapters/postgres-flow-store.ts,http/oidc-start.ts}`.
  - `apps/web/app/api/oidc/start/route.ts`.
- **Pattern:** precedent adapters, with `IdentityProvider.start` extended by `prompt?: 'select_account'` (forwarded as `queryParams`). **[A-05]** Google rejects `prompt=login` (it documents only `none`, `consent`, `select_account`), so reauth uses `prompt=select_account` plus a fresh PKCE. This proves the browser can still complete a Google sign-in as the same subject, not a fresh password entry (weaker than upstream `max_age`/`auth_time`); recorded in §12.1 D2.
- **Flow:**
  1. Validate `mode`.
  2. For `reauth`, require a session, else 302 `/?oidc-error=link-expired#/settings/account`.
  3. Throttle **[A-06/B-04] [RA-06/RB-03]**: per client address, like upstream (`api/oidc/routes.js:153`, `api/server.js:2387`).
     - **Address source (trust only the platform).** On Vercel (`VERCEL` set) the address is the first hop of `x-vercel-forwarded-for`, a header Vercel's edge sets and a client cannot forge; Vercel also overwrites `x-forwarded-for` and `x-real-ip` with the client address, but this plan reads only the Vercel-named header and IGNORES `x-forwarded-for`/`x-real-ip` there, so a forged header cannot pick a bucket. **[RA3-02]** Source: Vercel request headers doc, https://vercel.com/docs/headers/request-headers (Vercel overwrites `x-forwarded-for` to prevent spoofing; `x-vercel-forwarded-for` stays reliable behind another proxy). Off Vercel (loopback dev/CI only, the fake provider and loopback ORIGIN guard) the address is the last entry of `x-forwarded-for` (the one the nearest proxy added), else `unknown`.
     - **Normalization (port of `limitAddress`, `api/server.js:1236-1251`, with `ipv6Groups`).** An IPv4-mapped IPv6 (`::ffff:a.b.c.d`) becomes its IPv4; any other IPv6 is counted by its /64 (first four groups, `g1:g2:g3:g4::/64`), so one household or VPS cannot take 2^64 buckets; a malformed value counts as `unknown`. The normalized string is hashed with SHA-256 before storage or comparison. Pure function in `packages/domain/src/http/client-address.ts`.
     - More than 30 flows from one normalized address in 60 s gives `throttled` (CA-073). **[RB3-01]** The throttle counts ALL rows (used or not) for that `client_hash` with `created_at >= now() - interval '60 seconds'`, so a consumed flow still counts within its 60 s window. The hash is stored in `oidc_flows.client_hash bytea` (T0.5).
     - **Bounded growth by pruning, never by refusing (replaces the global refusing cap).** Decision: prune, with a high ceiling. **[RB3-01]** Every start first deletes only rows with `expires_at < now()` OR (`used_at is not null and created_at < now() - interval '60 seconds'`); used rows younger than 60 s are kept because the throttle still counts them. **[RB3-02/RA3-01]** If more than 5,000 unexpired rows remain, the start evicts the excess, UNUSED rows only (`used_at is null`), from the heaviest `client_hash` buckets first (the address with the most rows first, oldest first within it), so a 1-row address is evicted last; it then inserts. The eviction subquery that selects the victim ids ends in `FOR UPDATE SKIP LOCKED` (applied on the outer select over `oidc_flows`, because Postgres rejects `FOR UPDATE` on a query level that uses window functions or aggregates), so concurrent starts never deadlock and never wait on each other's victims. The plan has no advisory lock on `oidc_flows` (the advisory lock in T1.6 step 5 is name assignment only), so `SKIP LOCKED` alone is the concurrency control. A start is never refused because the table is full, so a flood from many /64s cannot lock the four family members out. Worst case (updated): a flooder's rows sit in heavy buckets (each /64 can add up to 30 per minute), so those are evicted first; an in-flight flow of a 1-row address is evicted only when every remaining unused row belongs to a bucket of equal or smaller size, i.e. the table holds more than 5,000 distinct single-row addresses within the 600 s TTL. That victim sees `oidc-error=state` and retries. Evicting unused rows can drop rows the throttle would have counted; accepted, since the eviction only happens above the 5,000 ceiling and per-address throttling already caps each /64 at 30/min. Justification: 5,000 rows of hashes is a few hundred KB (RNF free tier) and the family needs at most a handful of live flows.
  4. (Superseded by the pruning in step 3: expired flows, and used flows older than 60 s, are deleted at every start.)
  5. Generate `state` and `binding` (32 bytes each, base64url) and insert their hashes with a TTL of 600 s.
  6. Set the flow cookie `__Host-gymoidc`/`gymoidc` (`Path=/; Max-Age=600; HttpOnly; Secure(https); SameSite=Lax`).
  7. 302 to the provider URL with `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer` (`api/oidc/routes.js:64-65`).
  8. Provider start failure gives `oidc-error=provider`.
- **Spike (first step, timeboxed, result recorded in engram and in D2):** check whether local GoTrue accepts `redirect_to=<ORIGIN>/api/oidc/callback?state=<state>` against a glob in `additional_redirect_urls`. If yes, `state` travels in `redirect_to`. If no, the flow is keyed by the binding cookie alone.
- **Tests:**
  ```
  describe("RF-001 GET /api/oidc/start")
    it("CA-008 answers 302 to the provider authorize URL with code_challenge and code_challenge_method S256 (case-insensitive)")
    it("CA-008 sets the flow cookie __Host-gymoidc with Path=/, Max-Age=600, HttpOnly, Secure, SameSite=Lax")
    it("CA-008 binds a fresh state per request (redirect_to carries it) and stores only hashes")   // shape per [D2]
    it("CA-008 sends no-store, no-cache and no-referrer headers")
    it("CA-009 answers 400 {error:'unknown mode'} for mode=app, link or junk")
    it("RF-001 throttled start redirects with oidc-error=throttled")
    it("CA-073 throttling address A does not throttle address B")
    it("CA-073 on Vercel the address is the first hop of x-vercel-forwarded-for; a client-forged x-forwarded-for or x-real-ip does not change the bucket; only the hash is stored")   // retargeted by [RA-06/RB-03], stricter, see section 16
    it("CA-088 two addresses in one /64 share a bucket")   // [RA-06/RB-03]
    it("CA-088 two addresses in different /64s do not share a bucket")
    it("CA-088 an IPv4-mapped address throttles with its IPv4")
    it("CA-088 a malformed address counts as unknown and never throws")
    it("CA-089 flooding from many /64s does not refuse a new start from a fresh address")   // retargeted by [RA-06/RB-03] (the refusing global cap is replaced by pruning), see section 16
    it("CA-089 a start prunes expired flows and used flows older than 60 s and, above 5,000 unexpired rows, evicts only unused rows (heaviest client_hash bucket first, oldest first), never refusing")   // tightened by [RB3-01], [RB3-02/RA3-01]
    it("CA-089 per-address counts below the ceiling are unaffected by pruning")
    it("CA-073 a consumed flow still counts toward the per-address throttle within 60 s")   // [RB3-01]
    it("CA-089 a 1-row address's in-flight flow survives a flood from many /64s")   // [RB3-02/RA3-01]
    it("RF-001 provider failure redirects with oidc-error=provider")
  describe("RF-001 identity provider selection")
    it("RF-001 refuses the fake provider when VERCEL_ENV is set or ORIGIN is not loopback")
  describe("RF-001 Supabase adapter")
    it("RF-001 reads e-mail, email_verified and sub from the google identity_data, never user_metadata")
    it("RF-001 forwards prompt=select_account only for reauth, and never prompt=login")   // retargeted by [A-05], stricter, see section 15
  ```
- **Seam:** unit (adapter with a stubbed Supabase client, as in the precedent `supabase-google-identity.test.ts`); integration (flow store and start handler against local Postgres).
- **Verify:** `pnpm exec vitest run --project unit apps/web/modules/auth && pnpm exec vitest run --project integration tests/integration/oidc-start.int.test.ts`
- **Done:** green; spike result recorded.

### T1.6 GET /api/oidc/callback (web mode) and first-login profile
- **Requirements:** RF-001 (CA-001..CA-007, CA-078, CA-090), RF-004 (CA-023, CA-024, CA-026, CA-005), RF-002 (session issue; CA-071 `admitted_email` stored). **[RA3-03]** (cosmetic: lists the CAs its tests reference)
- **Files:** `apps/web/modules/auth/{application/complete-sign-in.ts,adapters/postgres-profile-directory.ts,http/oidc-callback.ts}`, `apps/web/app/api/oidc/callback/route.ts`.
- **Order:**
  1. **[A-12]** Atomic flow claim (section 3, item 7) FIRST, else `state`. This matches upstream (`api/oidc/routes.js:188-200`): an unauthenticated forged callback never reaches the `error` branch.
  2. Provider `error` param, only after a successful claim: `access_denied` gives `cancelled`, anything else gives `provider`.
  3. `identity.complete`: `pkce_missing` gives `state`, `exchange_failed` gives `token`, everything else gives `provider`.
  4. Allow-list, else `group` plus discard **[RA-05]** plus revocation: when the verified Google subject already has a profile (lookup by `google_sub`), set `revoked_at=now()` on ALL that profile's sessions in the same statement flow as the refusal (upstream `api/oidc/routes.js:239`); an unknown subject has nothing to revoke. A failure of the revocation answers `provider`, no cookie.
  5. One tx **[A-07/B-08]**: `pg_advisory_xact_lock` (transaction-level only, never session-level, safe behind a transaction pooler) on name assignment; upsert the profile by `google_sub` (create with `rand(12)` id and `nameFor`; set `auth_user_id`); insert the session (`provider_auth_at = now`, `admitted_email` = the verified Google e-mail lower-cased [A-01/B-02]); revoke the session already in the cookie. A retry after a `name_key` unique violation uses a SAVEPOINT inside the tx (or a fresh tx outside it); it never continues on an aborted tx.
  6. Set the session cookie, clear the flow cookie, 302 `/?oidc=signed-in#/`.
  7. Any exception: no cookie, `provider`, discard only when no profile references the auth user.
- **Tests (integration, fake IdP with fixed outcomes):**
  ```
  describe("RF-001 callback, web mode")
    it("CA-001 a verified listed e-mail gets 302 /?oidc=signed-in#/ and a session cookie")
    it("CA-002 an unlisted e-mail gets 302 /?oidc-error=group#/, no cookie, no app_sessions row, no profile, auth user discarded")
    it("CA-003 a listed e-mail in other letter case is admitted")
    it("CA-004 an unverified listed e-mail is denied exactly as CA-002")
    it("CA-090 a known subject refused as group has all its sessions revoked (revoked_at set) and an unknown subject creates nothing")   // [RA-05]
    it("CA-090 re-adding a removed email does not revive a session that was refused")
    it("CA-005 a known subject returning with a different still-listed e-mail enters the same profile")
    it("CA-006 unknown, used, expired state or a missing or mismatching flow cookie gets oidc-error=state and no session")
    it("CA-006 a replayed callback with the same state is refused and leaves app_sessions unchanged")
    it("CA-007 error=access_denied with a valid claimed state gets oidc-error=cancelled")
    it("CA-078 a forged callback with error=access_denied and no or unknown state gets oidc-error=state")   // [A-12]
    it("CA-071 the created session stores admitted_email equal to the verified lower-cased Google e-mail")   // [A-01/B-02]
    it("RF-001 exchange failure gets oidc-error=token; other provider errors get oidc-error=provider")
  describe("RF-004 first login")
    it("CA-023 creates a profile with a 16-char base64url id and the claims-derived name")
    it("CA-024 a second profile with the same name gets ' 2' (two concurrent first logins never share a name_key)")
    it("CA-024 the naming race holds through the local transaction-mode pooler (prepare:false) and a unique-violation retry uses a SAVEPOINT")   // [A-07/B-08]
    it("CA-026 a repeated sign-in of the same subject creates no new profile")
  describe("RF-002 issue (fail closed)")
    it("RF-002 a database failure during sign-in sets no cookie and creates no profile (row counts identical)")
  ```
- **Seam:** integration (handler + Postgres + fake IdP).
- **Verify:** `pnpm exec vitest run --project integration tests/integration/oidc-callback.int.test.ts` and the `@pooled` tests once through `pooledDatabaseUrl()` (`pnpm exec vitest run --project integration -t '@pooled' tests/integration/oidc-callback.int.test.ts`; T0.5 pooler run; the helper throws when it is missing or not on port 55629) **[RB-05]** **[RB3-04/RA3-06]**.
- **Done:** green; denied identities discarded (fake records it).

### T1.7 /api/config, /api/me, /api/logout, /api/logout/all
- **Requirements:** RF-002 (CA-013, CA-014), RF-003 (CA-017, CA-018), RF-004 (CA-021, CA-022).
- **Files:** `apps/web/modules/{config/http/config.ts,auth/http/me.ts,session/http/logout.ts}` and the matching `app/api/*/route.ts`.
- **Tests:**
  ```
  describe("RF-003 GET /api/config")
    it("CA-017 without a session answers exactly {allow_guest:false, signed_in:false, oidc:{label:'Google', only:true}, default_lang:'es'}")
    it("CA-018 with a valid session signed_in is true and no disabled-feature key appears (media, coach, shared, integrations, trainers, api_tokens, mcp, password_login, invite_only)")
    it("RF-003 a revoked session cookie gives signed_in:false")
    it("CA-071 a session whose admitted_email was removed from ALLOWED_EMAILS gives signed_in:false")   // [A-01/B-02]
  describe("RF-004 GET /api/me")
    it("CA-021 without a session answers 401 {error:'not signed in'}")
    it("CA-022 with a session answers 200 {user:{id, name, admin:false, oidc:true}} and nothing else")
    it("CA-011 a revoked cookie answers 401 {error:'not signed in'} on /api/me")   // [A-13/B-11]
    it("CA-011 an expired cookie answers 401 {error:'not signed in'} on /api/me")
    it("CA-012 a cookie whose profile was deleted answers 401 {error:'not signed in'} on /api/me")
    it("CA-071 a removed e-mail answers 401 {error:'not signed in'} on /api/me")   // [A-01/B-02]
  describe("RF-002 POST /api/logout")
    it("CA-013 answers 200 {ok:true}, clears both cookie names and the session no longer resolves")
    it("RF-002 answers 200 {ok:true} with clearing cookies even without a session")
  describe("RF-002 POST /api/logout/all")
    it("CA-014 revokes every session of the profile and answers 200 {ok:true}")
    it("RF-002 answers 401 without a session")
    it("RF-002 never touches another profile's sessions")
  ```
- **Seam:** integration.
- **Verify:** `pnpm exec vitest run --project integration tests/integration/config-me-logout.int.test.ts`
- **Done:** green.

### T1.8 /api/data GET, /api/data/rev, PUT (atomic)
- **Requirements:** RF-005 (CA-027..CA-041, CA-072, CA-074, CA-086), RF-010 (CA-069 no change), RNF-002, RNF-007, ADR 0005. **[D3]** **[A-03/B-06]** **[A-04/B-01]** **[A-08/B-05]** **[RA-01/RB-01]** **[RB-05]**
- **Files:** `apps/web/modules/sync/{ports.ts,stamp.ts,sync-stamps.d.ts,adapters/postgres-state-repository.ts,application/put-state.ts,http/data.ts}`, `app/api/data/route.ts`, `app/api/data/rev/route.ts`.
- **Repository:**
  - `withLockedState(profileId, fn)` **[A-08/B-05]**: in ONE transaction, ALWAYS first `select ... from profiles where id=$1 for update`, and only then read `profile_state`. The profile row is the lock, so concurrent first writes on a missing `profile_state` row serialize; `insert ... on conflict do nothing` for the empty row is not used. A missing row is `cur=null`. Locking is row-level (`for update`), never session-level, so it is safe behind a transaction pooler [A-07/B-08].
  - Write is `insert ... on conflict (profile_id) do update set state=$text, rev=$rev, wid=$wid, updated_at=now()`. `state` is stored as the exact JSON text (`JSON.stringify` of the committed document) in a `text` column, `rev` as an `int` and `wid` as `text` (the committed `_wid`, null when absent) in the same statement [A-04/B-01] [RA-01/RB-01]; reads `JSON.parse` the text. **[RA-01/RB-01]** `readRev(profileId)` runs `select rev, wid from profile_state where profile_id=$1` and NEVER selects `state`; `GET /api/data/rev` uses only it.
  - An unreadable state (text that does not parse, or parses to a non-object) gives 503 `state unreadable`.
  - **Stored-size cap [A-03/B-06]:** inside the transaction, after the `stampPut`/commit fields are computed, serialize the response body `{state: forClient(next), rev}`; if it exceeds 4,000,000 bytes, answer 413 `{error:'body too large'}` and mutate nothing (this guards stored growth from put-back/merge that the request cap cannot see). Because every stored document passes this check, GET and 409 bodies cannot exceed the cap.
- **Tests:**
  ```
  describe("RF-005 GET /api/data")
    it("CA-027 a new profile gets {state:null, rev:0}")
    it("CA-040 a stored state with _unstamped and _prior is served without them")
    it("RF-005 GET returns the stored document byte-identical (key order preserved)")   // [A-04/B-01]
    it("RF-005 a state containing \u0000 in a string stores and reads back")   // [A-04/B-01]
    it("RF-005 an unreadable stored state answers 503 state unreadable")
  describe("RF-005 GET /api/data/rev")
    it("RF-005 answers {rev, wid} and omits wid when the document has none")
    it("RF-005 /api/data/rev never selects state (the repository query text selects only rev, wid)")   // [RA-01/RB-01], CA-086; named "RF-005 /api/data/rev never selects state"
    it("RF-005 /api/data/rev never selects state: a 3,900,000-byte stored state whose rev poll answers in under 1 KB")   // [RA-01/RB-01]
    it("CA-041 after every write wid equals the _wid of the stored text (first write, update, put-back write, and a document without _wid stores null)")   // [RA-01/RB-01], extends CA-041
  describe("RF-005 auth")
    it("CA-028 GET /api/data, GET /api/data/rev and PUT /api/data answer 401 without a session")
    it("CA-011 revoked and expired cookies answer 401 {error:'not signed in'} on /api/data")   // [A-13/B-11]
    it("CA-012 a cookie whose profile was deleted answers 401 {error:'not signed in'} on /api/data")
    it("CA-071 a removed e-mail answers 401 on /api/data and /api/data/rev")   // [A-01/B-02]
  describe("RF-005 PUT /api/data")
    it("CA-029 a valid state without baseRev answers 200 {ok:true, ts, rev:1, wid} and GET returns it with rev 1")
    it("CA-030 baseRev equal to current advances rev by 1 and changes _wid")
    it("CA-031 baseRev different answers 409 {error:'conflict', rev, state} with the current state and the row is identical (state, rev, _wid, updated_at)")
    it("CA-032 correct baseRev with a different baseWid answers 409 and the row is identical")
    it("CA-033 two concurrent PUTs on the same baseRev: exactly one 200, one 409, the first write survives (deterministic lock-held race)")
    it("CA-033 replayed 20 times with parallel pairs: never two 200s, never a lost write")
    it("CA-033 concurrent first writes on a missing row with baseRev 0: exactly one 200, one 409")   // [A-08/B-05], also CA-074
    it("CA-033 the concurrency files pass through the local transaction-mode pooler with prepare:false")   // [A-07/B-08]
    it("CA-034 state {} answers 400 state required and the row is identical")
    it("CA-037 active is not stored")
    it("CA-038 stored newer resetAt/resetIds survive a write")
    it("CA-039 _wids keeps 50 after 55 writes")
    it("CA-041 stored _rev is cur+2 after a put-back, response rev cur+1, GET /api/data/rev reports cur+2")
    it("CA-069 an oversized body answers 413 and the row is identical")
    it("RNF-002 a 3,900,000-byte state round-trips PUT/GET")   // [A-03/B-06]
    it("RNF-002 a write whose stored form (after put-back/merge) exceeds the cap answers 413 and the row is identical")   // CA-072
    it("CA-063 a cross-site PUT answers 403 and the row is identical")
    it("RF-005 isolation: profile A can never read or write profile B's state")
  ```
- **Seam:** integration (handler + Postgres); the concurrency helper is ported from precedent `tests/integration/support/concurrency.ts`.
- **Verify:** `pnpm exec vitest run --project integration tests/integration/data.int.test.ts tests/integration/data-concurrency.int.test.ts` and, **[RB-05]**, the pooled run `pnpm exec vitest run --project integration -t '@pooled' tests/integration/data-concurrency.int.test.ts` (connections come from `pooledDatabaseUrl()`, which throws when the variable is missing or not on port 55629) **[RB3-04/RA3-06]**.
- **Done:** green; every refusal path has a row-identical assertion; the pooled run is green.

### T1.9 E2E walking skeleton on WebKit iPhone
- **Requirements:** CU-001, CA-001 (e2e), CA-019, CA-020, OBJ-003, RNF-004.
- **Files:** `tests/e2e/{support/sign-in.ts,cu-001.spec.ts,feature-gates.spec.ts}`. The fake identity uses a loopback-only cookie, as in the precedent `FAKE_IDENTITY_COOKIE`.
- **Tests:**
  ```
  describe("CU-001 walking skeleton")
    it("CA-001 a listed person signs in with Google (fake IdP) and lands on the app")
    it("CU-001 a workout logged on device A appears on device B after the rev poll")
    it("CA-002 an unlisted person sees the group error and has no session")
  describe("RF-003 feature gates")
    it("CA-019 a signed-in session never calls /api/coach, /api/integrations, /api/sharing, /api/trainer, /api/tokens, /api/calendar or /api/media")
    it("CA-019 the e2e visits Home, starts and finishes a workout, Plan/routine edit, Library, Stats, Settings > Account, Reminders/Notifications and Data/backup before asserting")   // [A-15/B-10]
    it("CA-020 finishing a workout POSTs /api/activity, gets 404 and shows no error")
  ```
- **Seam:** e2e (Playwright WebKit iPhone 15, network trace through `page.on('request')`). **[A-15/B-10]** CA-019 asserts the absence of dropped-endpoint calls only after the trace has recorded a navigation to each of the screens listed above (the test fails if any screen was not reached), so an unvisited screen cannot hide a call.
- **Verify:** `pnpm exec playwright test tests/e2e/cu-001.spec.ts tests/e2e/feature-gates.spec.ts`
- **Done (P1 GATE):** all P1 CAs green in CI; SRS section 7 rows RF-001..005 and RF-010 updated with evidence links.

## 6. Phase P2: account delete and passkeys stub

### T2.1 Reauth mode (start + callback)
- **Requirements:** RF-006 (CA-045, CA-046, CA-047, CA-077, CA-087, CA-090). **[A-05]** **[A-11]** **[RA-04/RB-02]** **[RA-05]**
- **Files:** extend `http/oidc-start.ts` and `application/complete-sign-in.ts`.
- **Rules:**
  - The reauth flow stores `profile_id`. Start sends `prompt=select_account` with a fresh PKCE (never `prompt=login`) [A-05].
  - **[A-11]** The reauth callback requires the CURRENT browser session (cookie) to still be valid for `flow.uid` (resolve returns a session whose profile equals the flow's `profile_id`, and the allow-list is re-checked against the current `ALLOWED_EMAILS`), as upstream does (`api/oidc/routes.js:218-229`). Otherwise no session is minted and the redirect is `link-expired#/settings/account`.
  - Callback: the subject's profile must equal the flow's `profile_id`, else `wrong-account#/settings/account`. In that case no session change, and discard only if no profile references that auth user.
  - **[RA-04/RB-02]** Admission on the FRESH identity: after `identity.complete` and the same-subject check, run the allow-list admission (`admits`: `emailVerified === true` and the lower-cased e-mail listed) on the e-mail the provider just returned, not on the stored `admitted_email`. Failure answers `oidc-error=group#/settings/account`, mints no session, discards only if no profile references the auth user, and revokes the profile's sessions (**[RA-05]**, same rule as T1.6 step 4). Upstream does this with `accessOf(claims)` (`api/oidc/routes.js:230-232`).
  - Success: new session with `provider_auth_at=now`, `admitted_email` = the FRESH verified e-mail lower-cased (never copied from the old session), the old session revoked, 302 `/?oidc=confirmed#/settings/account`.
- **Tests:**
  ```
  describe("RF-006 reauth")
    it("CA-046 mode=reauth without a session redirects with oidc-error=link-expired")
    it("CA-045 another Google subject gets oidc-error=wrong-account#/settings/account and provider_auth_at is unchanged")
    it("CA-045 the other subject's own profile and auth user are left untouched")
    it("CA-047 a correct reauth redirects to /?oidc=confirmed#/settings/account with a new session cookie carrying a fresh provider_auth_at")
    it("RF-006 reauth adds prompt=select_account (and never prompt=login) to the provider request")   // retargeted by [A-05], stricter, see section 15
    it("CA-077 reauth after logout-all mints no session")   // [A-11]
    it("CA-077 reauth after removal from ALLOWED_EMAILS is rejected and mints no session")   // [A-11]
    it("CA-087 reauth whose fresh Google email is unlisted or unverified mints no session (group)")   // [RA-04/RB-02]; asserts oidc-error=group#/settings/account, no new app_sessions row, provider_auth_at unchanged
    it("CA-087 a successful reauth stores admitted_email equal to the fresh verified lower-cased Google e-mail")
    it("CA-090 a reauth refused as group revokes the profile's sessions and a re-added email does not revive them")   // [RA-05]
  ```
- **Seam:** integration.
- **Verify:** `pnpm exec vitest run --project integration tests/integration/oidc-reauth.int.test.ts`
- **Done:** green.

### T2.2 POST /api/account/delete
- **Requirements:** RF-006 (CA-042, CA-043, CA-044, CA-076), RNF-007. **[A-09]**
- **Files:** `apps/web/modules/account/{application/delete-account.ts,adapters/postgres-account-repository.ts,http/delete.ts}`, `app/api/account/delete/route.ts`. `IdentityProvider.discard` is reused for the Supabase user.
- **Rules:** order of checks is session, then name (`trim() === profile.name`), then reauth (`now - provider_auth_at <= 5 min`). The tx sequence is in section 3, item 7. **[A-09]** Identity discard treats a 404 from the Supabase admin API (auth user already gone) as success; any other admin error answers 503 and mutates none of our rows. The adapter classifies 404 separately from other errors.
- **Tests:**
  ```
  describe("RF-006 POST /api/account/delete")
    it("RF-006 answers 401 without a session")
    it("CA-042 a wrong name answers 400 {code:'confirm-name'} and every row is identical")
    it("CA-043 a correct name without a provider sign-in in the last 5 minutes answers 403 {code:'reauth-required'} and nothing is deleted")
    it("CA-044 a correct name with a fresh reauth answers 200 {ok:true}, clears the cookie, deletes profile, state, sessions and the auth user")
    it("RF-006 an auth-user delete failure answers 503 and the profile, state and sessions are identical")
    it("RF-006 auth user already absent → 200 and rows deleted")   // CA-076 [A-09]
    it("RF-006 adapter: admin 404 is success; 401, 403, 429, 5xx and network errors are failures")   // unit, [A-09]
    it("RF-006 another profile's rows are untouched")
    it("RF-010 a cross-site delete answers 403 and deletes nothing")
  ```
- **Seam:** integration (fault injection on the fake `discard`).
- **Verify:** `pnpm exec vitest run --project integration tests/integration/account-delete.int.test.ts`
- **Done:** green.

### T2.3 Passkeys stub and absent routes
- **Requirements:** RF-007 (CA-048, CA-049, CA-051).
- **Files:** `apps/web/app/api/account/passkeys/route.ts`, `modules/account/http/passkeys.ts`.
- **Tests:**
  ```
  describe("RF-007 GET /api/account/passkeys")
    it("CA-048 with a session answers 200 {passkeys:[], password:false, lastWayIn:true}")
    it("CA-049 without a session answers 401")
  describe("RF-007 absent routes")
    it("CA-051 /api/login/options answers 404")
    it("RF-007 /api/register/*, /api/pair/*, /api/device-link/*, /api/watch/*, /api/oidc/link, /api/oidc/unlink, other /api/account/* answer 404")
  ```
- **Seam:** integration (CA-048/049); unit (404s).
- **Verify:** `pnpm exec vitest run --project integration tests/integration/passkeys.int.test.ts && pnpm exec vitest run --project unit apps/web/app/api`
- **Done (P2 GATE):** green in CI; SRS RF-006/007 updated.

## 7. Phase P3: SPA branding and patches (RF-008)

Patch rule (D7, recommended):
- Every patch is a code branch behind `import.meta.env.VITE_MIKOGYM === '1'`, or a Vite plugin active only when that variable is set.
- `scripts/build-spa.mjs` sets it. Upstream tests run without it, so the 898 upstream files stay unchanged and green.
- The mikogym behaviour is proven by new test files under `vendor/opengym/frontend/src/mikogym/*.test.jsx` (Vitest 4, happy-dom, `vi.stubEnv('VITE_MIKOGYM','1')` then `vi.resetModules()` then dynamic `import()`, with a control assertion that `isMikogym()` is true; see T3.1), listed in the `vendor/PATCHES.md` "Added files" table, and by e2e on the real build.
- If the owner rejects D7, the upstream tests each patch invalidates go to the owner first (section 12, D7 list).

### T3.1 Patch infrastructure
- **Requirements:** RNF-011, ADR 0002.
- **Files:**
  - `vendor/opengym/frontend/src/mikogym/flag.js` **[A-16/B-09]**: `export const isMikogym = () => import.meta.env.VITE_MIKOGYM === '1'`, a function evaluated at call time, not a module-level constant. Every gated branch in patched upstream files calls `isMikogym()` at render/use time. Every `src/mikogym/*.test.jsx` sets the flag with `vi.stubEnv('VITE_MIKOGYM','1')` then `vi.resetModules()` then a dynamic `import()` of the module under test (helper `src/mikogym/with-flag.js`), restores with `vi.unstubAllEnvs()`, and includes a control assertion that `isMikogym()` is true inside the test.
  - `vendor/opengym/frontend/vite.config.js`: patch P0, adds the gated `mikogymBrand` plugin and must keep the lines `sw-lazy.test.js:77-79` greps for.
  - `vendor/PATCHES.md` rows P0..P6.
- **Tests:**
  ```
  describe("SCF-050 patch flag")
    it("SCF-050 isMikogym() is false when VITE_MIKOGYM is unset and true when it is '1'")   // retargeted from a constant to a function by [A-16/B-09]
    it("SCF-050 isMikogym() reflects a later vi.stubEnv without a module reload (call-time evaluation)")
    it("SCF-050 the with-flag helper yields freshly imported modules with isMikogym() true (control assertion)")
  ```
  The `SCF-010` vendor check must now list P0 and the added files.
- **Seam:** SPA unit (Vitest 4).
- **Verify:** `npm --prefix vendor/opengym/frontend exec -- vitest run src/mikogym src/lib/sw-lazy.test.js && node scripts/verify-vendor.mjs`
- **Done:** green; the upstream suite is unchanged in its pass set.

### T3.2 P1 Google-only login
- **Requirements:** RF-008 (CA-052). **[D9]**
- **Files:** `vendor/opengym/frontend/src/views/Login.jsx`. Gate the break-glass block at `Login.jsx:131-134`, plus a test.
- **Tests:**
  ```
  describe("RF-008 P1 login, mikogym build")
    it("CA-052 with oidc.only shows only the Google button: no passkey, password, guest or 'Admin? Use your passkey'")
    it("CA-052 the button reads the es string for 'Sign in with {0}' with label Google")   // wording per [D9]
  ```
- **Seam:** SPA unit.
- **Verify:** `npm --prefix vendor/opengym/frontend exec -- vitest run src/mikogym/login.test.jsx src/views/Login.oidc.test.jsx`
- **Done:** both green; `Login.oidc.test.jsx` unchanged.

### T3.3 P2 hide rows without endpoints (+ P5 push, P6 pair)
- **Requirements:** RF-007/RF-008 (CA-050), contract section 3 "silent degradation" (push).
- **Files:**
  - `vendor/opengym/frontend/src/views/Settings.jsx:1398-1401` (PasskeysRow, OidcRow, DeviceLinkRow, Pair the mobile app) and `NotificationsCard` (push switch, around `Settings.jsx:909`). All gated.
  - The admin passkey button is in T3.2.
- **Tests:**
  ```
  describe("RF-007 P2 account settings, mikogym build")
    it("CA-050 the account page shows no Passkeys, Sign in with provider, device code or Pair the mobile app row")
    it("CA-050 Sign out and Sign out everywhere remain")
    it("RF-008 P5 the reminders page shows no push switch, so enablePush is never reachable")
  ```
- **Seam:** SPA unit.
- **Verify:** `npm --prefix vendor/opengym/frontend exec -- vitest run src/mikogym/settings-rows.test.jsx src/views/Settings.passkeys.test.jsx src/components/OidcAccount.test.jsx`
- **Done:** green.

### T3.4 P3 brand: index.html, manifest, icons, theme, BrandLogo, boot screen
- **Requirements:** RF-008 (CA-054). **[D8]**
- **Files:**
  - Gated plugin `mikogymBrand` with `transformIndexHtml`:
    - `<title>`, `apple-mobile-web-app-title`, `theme-color #0c0e12` and the boot-error strings (`frontend/index.html:51-71`).
    - `closeBundle` writes `manifest.json` (name, short_name `mikogym`, description, icons).
    - It copies the icons generated from `brand/*.svg` (`brand/build-logo.cjs` reused or extended; sizes listed in the existing manifest).
  - `frontend/src/components/BrandLogo.jsx` (gated).
  - SW cache names follow D8 (default: unchanged).
- **Tests:**
  ```
  describe("RF-008 P3 brand build")
    it("CA-054 the mikogym build's index.html has title and apple-mobile-web-app-title mikogym and theme-color #0c0e12")
    it("CA-054 manifest.json name/short_name are mikogym and every icon file exists in the output")
    it("CA-054 BrandLogo renders the mikogym mark in the mikogym build and the upstream mark otherwise")
    it("CA-054 sw.js cache names per [D8]")
  ```
- **Seam:** script test over a real mikogym build (`tests/scripts/spa-brand.test.ts`, root Vitest unit, reads `.spa-dist`); SPA unit for BrandLogo.
- **Verify:** `pnpm build:spa && pnpm exec vitest run --project unit tests/scripts/spa-brand.test.ts && npm --prefix vendor/opengym/frontend exec -- vitest run src/mikogym/brand-logo.test.jsx`
- **Done:** green.

### T3.5 P4 source link and notices
- **Requirements:** RF-008 (CA-056), RNF-010. **[PD-05]**
- **Files:** `vendor/opengym/frontend/src/views/Settings.jsx:1351`. The source href becomes `import.meta.env.VITE_SOURCE_URL` in the mikogym build. The Gym visual attribution (`:1352-1355`) is kept word for word, and the NOTICE link points to the mikogym repo `NOTICE.md`.
- **Tests:**
  ```
  describe("RF-008 P4 footer, mikogym build")
    it("CA-056 the Settings footer links to the mikogym repository source (VITE_SOURCE_URL)")
    it("CA-056 the Gym visual attribution text is identical to upstream and links to NOTICE.md")
  ```
- **Seam:** SPA unit.
- **Verify:** `npm --prefix vendor/opengym/frontend exec -- vitest run src/mikogym/footer.test.jsx src/tap-targets.test.js`
- **Done:** green.

### T3.6 P3 e2e and parity gate
- **Requirements:** CA-052, CA-054, CA-055, CA-056 (e2e), CA-057.
- **Files:** `tests/e2e/branding.spec.ts`.
- **Tests:**
  ```
  describe("RF-008 mikogym SPA on iPhone")
    it("CA-052 signed out: only the Google button, Spanish copy")
    it("CA-055 a device with no language preference shows Spanish and other languages stay selectable")
    it("CA-054 the served manifest and title say mikogym with theme-color #0c0e12")
    it("CA-056 Settings footer shows the source link, Gym visual attribution and NOTICE link")
  describe("RF-008 upstream parity")
    it("CA-057 the upstream SPA suite passes (CI job spa-suite)")
  ```
- **Seam:** e2e; CI job.
- **Verify:** `pnpm exec playwright test tests/e2e/branding.spec.ts && pnpm test:spa`
- **Done (P3 GATE):** green in CI; the PATCHES.md table complete with upstream file:line per patch.

## 8. Phase P4: exercise media (RF-009)

### T4.1 Upload script and bucket verification
- **Requirements:** RF-009 (CA-062), RNF-010, PD-04 (verified below).
- **Files:** `scripts/upload-media.mjs`, `tests/scripts/upload-media.test.ts`, `tests/integration/media-bucket.int.test.ts`.
- **Script behaviour:**
  - Input is a local `catalogue/media` dir: the upstream clone, never committed.
  - Creates the private bucket `exercise-media` if absent (`public:false`, allowed MIME `image/webp`, `video/mp4`).
  - Uploads unmodified with `upsert:false`, concurrency 8, `cacheControl: 2592000`.
  - Resumable: skips objects whose stored size and sha256 metadata match.
  - Ends with a verification pass: counts per prefix and sha256 per file through download.
- **Tests:**
  ```
  describe("RF-009 upload-media")
    it("CA-062 after upload the bucket holds 6,554 still/*.webp and 6,554 clip/*.mp4 (fixture: scaled-down set, same rules)")
    it("CA-062 the verification pass fails naming the file when a checksum differs")
    it("RF-009 refuses names outside ^\\d{4,5}\\.(webp|mp4)$ and never re-encodes")
    it("RF-009 the bucket is private: an anonymous public URL answers 400/404")
  ```
- **Seam:** integration (local Supabase Storage); unit (name rules).
- **Verify:** `pnpm exec vitest run --project integration tests/integration/media-bucket.int.test.ts && pnpm exec vitest run --project unit tests/scripts/upload-media.test.ts`
- **Done:** green; the full real-set count check runs once against the hosted bucket in P5 (CA-062 production evidence).

### T4.2 /exercise-media/* route
- **Requirements:** RF-009 (CA-059, CA-060, CA-061, CA-070, CA-075), PD-03. **[D4]** **[D14]** **[A-10/B-07]**
- **Files:** `apps/web/modules/media/{http/media.ts,adapters/supabase-media-store.ts,ports.ts,testing/in-memory.ts}`, `app/exercise-media/[kind]/[name]/route.ts`.
- **Rules:**
  1. Kind must be `still` with `.webp` or `clip` with `.mp4`, and the name must match the pattern, else 404.
  2. A session is required, else 401 (D14).
  2b. **[A-10/B-07]** The proxy supports a single `Range` request: 206 with `Accept-Ranges: bytes` and `Content-Range`, the Range header passed through to Storage, `Content-Length` of the slice; an unsatisfiable range answers 416; multi-range is answered with the full 200. Every 200 also carries `Accept-Ranges: bytes`. (iOS Safari requires Range support to play `<video>`.)
  3. D4 = proxy (recommended): download from Storage and answer 200 with `image/webp`/`video/mp4`, `Cache-Control: private, max-age=2592000, immutable` and `Cross-Origin-Resource-Policy: same-origin`. A missing object gives 404.
  4. D4 = 302 (as approved): `createSignedUrl(path, 3600)`. A missing object gives 404. The 302 carries `Cache-Control: private, max-age=3000`, and the CSP gets the Storage host.
- **Tests:**
  ```
  describe("RF-009 GET /exercise-media/*")
    it("CA-059 an existing still answers 200 image/webp with bytes identical to the original")   // via redirect follow when D4=302
    it("CA-060 an existing clip answers 200 video/mp4 with bytes identical to the original")
    it("CA-061 a missing name or a name outside the pattern answers 404")
    it("CA-061 a .mp4 under still/ answers 404")
    it("RF-009 without a session answers 401 and reveals no URL")
    it("RF-009 cache headers per [D4]")
    it("RF-009 a Range request to a clip answers 206 with the exact slice")   // integration, CA-075 [A-10/B-07]
    it("RF-009 an unsatisfiable Range answers 416 and a 200 carries Accept-Ranges: bytes")
  ```
  e2e (`tests/e2e/media.spec.ts`, WebKit iPhone): `it("RF-009 a clip plays with the service worker bypassed")` (Playwright `serviceWorkers: 'block'`; the video element reaches `canplay` and `currentTime` advances) [A-10/B-07].
- **Seam:** integration (handler + local Storage); one e2e check that an exercise image renders on iPhone WebKit (`tests/e2e/media.spec.ts`).
- **Verify:** `pnpm exec vitest run --project integration tests/integration/media-route.int.test.ts && pnpm exec playwright test tests/e2e/media.spec.ts`
- **Done (P4 GATE):** green in CI.

## 9. Phase P5: delivery

### T5.1 Deployment configuration in code
- **Requirements:** INT-004, RNF-001, RNF-006, ADR 0008. **[D5]**
- **Files:**
  - `vercel.json`: `installCommand` `pnpm install --frozen-lockfile && npm ci --prefix vendor/opengym/frontend`, `buildCommand` `pnpm build`, the `regions` pinned to the Supabase region (A2).
  - `crons` only if D5 = keep-alive: one daily job to `/api/internal/keepalive` guarded by `CRON_SECRET` (precedent `modules/scheduler/cron-secret.ts`), doing one tiny write: `update keepalive set touched_at=now() where id=1` (table defined in T0.5) [A-02/B-03]. After the touch it also checks `keepalive.last_backup_at` and answers 503 `{error:'backup stale'}` when it is older than 10 days **or is null** (never backed up counts as stale, CA-091) (T5.4).
  - `next.config.ts` `outputFileTracingExcludes` for `public/**` and `vendor/**` except `api/sync-stamps.js`.
  - `instrumentation.ts` boot validation (precedent).
  - `.env.example` updated.
- **Tests:**
  ```
  describe("RNF-006 secrets")
    it("RNF-006 the client bundle contains no SUPABASE_SECRET_KEY, DATABASE_URL or ALLOWED_EMAILS value (build scan)")
    it("RNF-006 no NEXT_PUBLIC_* variable is read anywhere")
  describe("RNF-001 deployment shape")
    it("RNF-001 no function bundle includes the SPA output or vendored catalogue (trace scan under 50 MB)")
  describe("RF-001 keepalive [D5]")
    it("RF-001 keepalive refuses a request without the cron secret and mutates nothing")
  ```
- **Seam:** script tests over `.next` output; unit for keepalive.
- **Verify:** `pnpm build && pnpm exec vitest run --project unit tests/scripts/deploy-shape.test.ts`
- **Done:** green.

### T5.2 Provision hosted services (owner-authorized, bundle A2)
- **Steps (executor after authorization):**
  1. Create the hosted Supabase project in region R.
  2. Apply migrations (`supabase db push`).
  3. Enable the Google provider with the owner's OAuth client.
  4. Set Site URL and the redirect URLs `https://mikogym.indoorsolutions.cloud/api/oidc/callback` (plus the query form per D2).
  5. Run `upload-media.mjs` against the hosted bucket, then its verification pass (CA-062 production evidence).
  6. Create the Vercel project from the public repo with the env vars:

     | Var | Value |
     |---|---|
     | `DATABASE_URL` | transaction pooler, port 6543 (`prepare:false` in code) |
     | `BACKUP_DATABASE_URL` (GitHub repository secret, not a Vercel var) | SESSION pooler, port 5432, see T5.4 |
     | `ORIGIN` | `https://mikogym.indoorsolutions.cloud` |
     | `ALLOWED_EMAILS` | PD-02 |
     | `SUPABASE_URL` | hosted project |
     | `SUPABASE_PUBLISHABLE_KEY` | hosted project |
     | `SUPABASE_SECRET_KEY` | hosted project |
     | `MEDIA_BUCKET` | `exercise-media` |
     | `CRON_SECRET` | only if D5 |

  7. Add the domain. **[RA3-02]** The `mikogym` CNAME must be DNS-only (not proxied by Cloudflare or any other reverse proxy); otherwise every request carries the proxy's edge IPs and the whole family shares one throttle bucket. The executor checks this at A2 (the record shows DNS-only, and a request from a second network yields a different `x-vercel-forwarded-for`) and reports the result to the owner.
- **Verify:** `vercel env ls production` lists every name; `supabase migration list --linked` matches local.

### T5.3 Production smoke and close
- **Requirements:** CU-001 end to end, RNF-001, DoD.
- **Steps:**
  1. Owner signs in on iPhone. The executor never handles credentials.
  2. Read-only scripted smoke: `curl -sI https://mikogym.indoorsolutions.cloud/` gives 200 with `index.html` headers; `/api/config` gives the CA-017 body; `/foo` gives 302 `/`; `/exercise-media/still/0001.webp` without a session gives 401.
  2b. **[A-05]** Real-Google reauth step (owner on iPhone): Settings > Account > delete-account confirm triggers reauth; confirm Google shows the account chooser (`prompt=select_account`) and returns to `/?oidc=confirmed#/settings/account` with a fresh `provider_auth_at`. Stop before confirming deletion.
  3. Update the SRS section 7 matrix with evidence links.
  4. Run `bash ~/.claude/hooks/dod-evidence.sh`.
- **Done (P5 GATE):** smoke output pasted; SRS 1.0 baseline proposed to the owner.

### T5.4 Encrypted backups + keep-alive   [A-02/B-03] [D5]
- **Requirements:** D5, RNF-006, CA-084, CA-085, CA-091. **[RA-02/RB-02]** **[RB-06]** **[RB3-03/RA3-04]** **[RA3-05]**
- **Files:** `.github/workflows/backup.yml`, `backup/age-recipient.pub` (public key, committed), `scripts/backup-restore-drill.sh`, `apps/web/app/api/internal/keepalive/route.ts` (from T5.1), `tests/scripts/backup-workflow.test.ts`, `tests/scripts/backup-drill.test.ts`, `docs/runbooks/restore.md`.
- **Workflow rules:**
  - Trigger: `schedule` (weekly) and `workflow_dispatch` only. Never `pull_request_target` or any PR trigger. `permissions: contents: read, actions: write` only.
  - `pg_dump` connects through the Supabase SESSION pooler (port 5432, IPv4). The direct host is IPv6-only and the transaction pooler (6543) is unsuitable for `pg_dump`. Connection string only in the repository secret `BACKUP_DATABASE_URL`; no other secret needed.
  - `pg_dump` client major version is installed explicitly (`postgresql-client-<N>`) **[RA3-05]** with N EQUAL to the hosted server major version AND to `supabase/config.toml` `[db] major_version` (the three values are pinned together; the server major is recorded at T5.2 and checked in the workflow by comparing `pg_dump --version` with `show server_version_num` and with the `config.toml` value; the job fails on ANY mismatch, higher or lower).
  - Dump scope: schema `public` only, DATA ONLY (auth users are re-created on next sign-in by `google_sub`; media is re-uploadable; the schema comes from the versioned migrations, see the restore drill). Command shape: `mkfifo size.fifo hdr.fifo`, start two background readers (`wc -c < size.fifo > dump.size & pid_size=$!` and `grep -c '^COPY public\.profile_state ' < hdr.fifo > dump.hdr & pid_hdr=$!`), then `pg_dump --schema=public --data-only --no-owner --no-privileges | tee size.fifo hdr.fifo | age -r "$(cat backup/age-recipient.pub)" -o backup.age`, so plaintext never touches disk or logs (`dump.size` and `dump.hdr` hold two integers only; the FIFOs carry the stream but never persist it). **[RB3-03/RA3-04]** Bash does not wait for `>(...)` process substitutions, so none is used. After the pipeline the step runs `wait "$pid_size"` and `wait "$pid_hdr"` (each exit code is checked; a non-zero code fails the step; `grep -c` exiting 1 on zero matches is treated as the header check failing) BEFORE it reads `dump.size` or `dump.hdr`.
  - **[RA-02/RB-02] Pipeline failure must fail the job.** The dump step declares `shell: bash` (GitHub then runs `bash -eo pipefail`) AND starts with `set -euo pipefail` explicitly, so a `pg_dump` failure (bad URL, auth, version, network) cannot be masked by `age` succeeding on empty input. The step then verifies, only after both `wait` calls returned, that the dump is non-trivial BEFORE upload without writing plaintext to disk: `dump.size` must be at least 1,000 bytes and `dump.hdr` must be at least 1 (the stream contained the `COPY public.profile_state` header); otherwise the step exits non-zero and nothing is uploaded.
  - Encrypts with `age` to the public key committed at `backup/age-recipient.pub`. The private key is held OFFLINE by the owner and never stored in GitHub (not as a secret, not as a variable).
  - Uploads only `backup.age` (artifact, retention 90 days). Dump content is never echoed (`set +x`, no `cat`/`echo` of the dump, `::add-mask::` for the connection string). Secrets only via repository secrets.
  - **[RA-02/RB-02]** `last_backup_at` is updated ONLY by a later step that runs with the default `if: success()` after the dump step, the size/header check and the artifact upload all succeeded: `update keepalive set last_backup_at=now() where id=1`. It is never set in the dump step and never under `if: always()`/`continue-on-error`.
- **60-day inactivity mitigation:** GitHub disables scheduled workflows after 60 days without repository activity. Two layers: (1) the last workflow step re-enables itself (`gh api -X PUT repos/$GITHUB_REPOSITORY/actions/workflows/backup.yml/enable`); (2) the daily Vercel cron `/api/internal/keepalive` answers 503 `{error:'backup stale'}` when `last_backup_at` is older than 10 days or `IS NULL` (never backed up is stale, CA-091 [RB-06]), which shows as a failing cron in the Vercel dashboard and runtime logs. The executor must report to the owner that delivery of a push alert needs the owner to enable Vercel failed-cron notifications (A2).
- **Tests:**
  ```
  describe("CA-084 backup restore drill (tests/scripts/backup-drill.test.ts, fails loudly when pg_dump/age are missing)")
    it("CA-084 dump (--data-only) → decrypt → supabase db reset → truncate app tables → restore → row counts equal for every public table")   // [RB-06]
    it("CA-084 truncate and restore run in one --single-transaction psql call with ON_ERROR_STOP, so a failed restore leaves the previous rows intact")   // [RA3-05], replaces the earlier wording (stricter: a failed restore never leaves empty tables)
    it("CA-084 the artifact is not readable without the private key and contains no plaintext SQL")
  describe("RNF-006 backup workflow lint (tests/scripts/backup-workflow.test.ts)")
    it("RNF-006 the workflow has no pull_request_target and only schedule and workflow_dispatch triggers")
    it("RNF-006 the workflow encrypts with age to backup/age-recipient.pub, uploads only *.age, and never echoes dump content")
    it("RNF-006 the workflow uses the session pooler port 5432 and checks pg_dump client major equals server major")   // [RA3-05]; also asserts the check compares with supabase/config.toml [db] major_version and fails on any mismatch
    it("RNF-006 no secret other than BACKUP_DATABASE_URL is referenced and no age private key appears anywhere in the repo")
    it("RNF-006 the dump step runs with pipefail and last_backup_at is updated only after a successful dump and upload")   // [RA-02/RB-02]; asserts shell: bash, 'set -euo pipefail' first in the dump step, the named FIFOs (mkfifo, no `>(` process substitution) and `wait` on BOTH reader PIDs (pid_size, pid_hdr) with their exit codes checked, positioned before the dump.size / dump.hdr reads [RB3-03/RA3-04], the size and COPY-header checks before the upload step, the last_backup_at step after the upload step with no if: always() / continue-on-error
  describe("CA-085 keepalive (unit)")
    it("CA-085 keepalive refuses a request without the cron secret and mutates nothing")
    it("RF-001 keepalive touches keepalive.touched_at and answers 503 backup stale when last_backup_at is older than 10 days")
    it("CA-091 null last_backup_at is stale: keepalive answers 503 backup stale and still touches touched_at")   // [RB-06]
  ```
- **Restore drill shape [RB-06]** (`scripts/backup-restore-drill.sh` and `docs/runbooks/restore.md`). Decision: data-only dump restored by truncate-then-restore into the schema that `supabase db reset` builds from the migrations, not a schema-bearing dump into an empty database. Justification: the migrations are the single versioned source of the schema (tables, RLS, the seeded `keepalive` row), so the restore cannot drift from or fight them (no ownership, RLS or extension DDL replay, no "relation already exists"); the dump stays small; and the runbook states the one cost, that the restore must run at the commit whose migrations produced the dump. Exact command shape:
  ```
  supabase db reset
  { echo "truncate public.profiles, public.profile_state, public.app_sessions, public.oidc_flows, public.keepalive cascade;"; age -d -i "$AGE_KEY" backup.age; } | psql "$DB" -v ON_ERROR_STOP=1 --single-transaction
  ```
  **[RA3-05]** Truncate and restore share ONE `--single-transaction` psql invocation, so a failed restore rolls back to the pre-restore data, never to empty tables. The truncate removes the rows the reset seeded (`keepalive`) so the restored data loads without key conflicts. The drill asserts row counts equal per public table after the restore.
- **Seam:** script tests (workflow YAML lint, restore drill on the local Supabase); unit/integration for keepalive.
- **Verify:** `pnpm exec vitest run --project unit tests/scripts/backup-workflow.test.ts && pnpm exec vitest run --project integration tests/scripts/backup-drill.test.ts apps/web/modules/keepalive`
- **Done:** green; one real workflow run after A2 produced an encrypted artifact, and the owner decrypted it offline once with the private key (restore drill on the hosted dump).

## 10. Requirement to task to test traceability

| CA | Task(s) | Seam | Test file |
|---|---|---|---|
| CA-001 | T1.6, T1.9 | int, e2e | `tests/integration/oidc-callback.int.test.ts`, `tests/e2e/cu-001.spec.ts` |
| CA-002 | T1.6, T1.9 | int, e2e | same |
| CA-003 | T1.1, T1.6 | unit, int | `packages/domain/src/auth/allow-list.test.ts`, callback |
| CA-004 | T1.1, T1.6 | unit, int | same |
| CA-005 | T1.6 | int | callback |
| CA-006 | T1.6 | int | callback |
| CA-007 | T1.6 | int | callback |
| CA-008 | T1.5 | unit, int | `apps/web/modules/auth/**`, `oidc-start.int.test.ts` [D2] |
| CA-009 | T1.5 | int | `oidc-start.int.test.ts` |
| CA-010 | T1.4 | unit, int | `session-cookie.test.ts`, `session-store.int.test.ts` |
| CA-011 | T1.4, T1.7, T1.8 | int | `session-store.int.test.ts`, `config-me-logout.int.test.ts` (`/api/me`), `data.int.test.ts` (`/api/data`) [RB-07] |
| CA-012 | T1.4, T1.7, T1.8 | int | same [RB-07] |
| CA-013 | T1.7 | int | `config-me-logout.int.test.ts` |
| CA-014 | T1.7 | int | same |
| CA-015 | T1.4 | unit | `session-cookie.test.ts` |
| CA-016 | T1.4 | unit | same |
| CA-017 | T1.7 | int | `config-me-logout.int.test.ts` |
| CA-018 | T1.7 | int | same |
| CA-019 | T1.9 | e2e | `feature-gates.spec.ts` |
| CA-020 | T1.9 | e2e | `feature-gates.spec.ts` |
| CA-021 | T1.7 | int | `config-me-logout.int.test.ts` |
| CA-022 | T1.7 | int | same |
| CA-023 | T1.1, T1.6 | unit, int | `naming.test.ts`, callback |
| CA-024 | T1.1, T1.6 | unit, int | same |
| CA-025 | T1.1 | unit | `naming.test.ts` |
| CA-026 | T1.6 | int | callback |
| CA-027 | T1.8 | int | `data.int.test.ts` |
| CA-028 | T1.8 | int | same |
| CA-029 | T1.2, T1.8 | unit, int | `commit-state.test.ts`, `data.int.test.ts` |
| CA-030 | T1.2, T1.8 | unit, int | same |
| CA-031 | T1.8 | int | `data.int.test.ts` (row identical) |
| CA-032 | T1.8 | int | same |
| CA-033 | T1.8 | int | `data-concurrency.int.test.ts` |
| CA-034 | T1.2, T1.8 | unit, int | `validate-put.test.ts`, `data.int.test.ts` |
| CA-035 | T1.2 | unit | `validate-put.test.ts` |
| CA-036 | T1.2 | unit | same |
| CA-037 | T1.2, T1.8 | unit, int | `commit-state.test.ts`, `data.int.test.ts` |
| CA-038 | T1.2, T1.8 | unit, int | same |
| CA-039 | T1.2, T1.8 | unit, int | same |
| CA-040 | T1.2, T1.8 | unit, int | `for-client.test.ts`, `data.int.test.ts` |
| CA-041 | T0.5, T1.2, T1.8 | int, unit | schema (incl. `wid` column), `commit-state.test.ts`, `data.int.test.ts` (rev and wid equal the stored text) |
| CA-042 | T2.2 | int | `account-delete.int.test.ts` |
| CA-043 | T2.2 | int | same |
| CA-044 | T2.2 | int | same |
| CA-045 | T2.1 | int | `oidc-reauth.int.test.ts` |
| CA-046 | T2.1 | int | same |
| CA-047 | T2.1 | int | same |
| CA-048 | T2.3 | int | `passkeys.int.test.ts` |
| CA-049 | T2.3 | int | same |
| CA-050 | T3.3 | SPA unit | `src/mikogym/settings-rows.test.jsx` |
| CA-051 | T2.3 | unit | `apps/web/app/api/**` |
| CA-052 | T3.2, T3.6 | SPA unit, e2e | `src/mikogym/login.test.jsx`, `branding.spec.ts` [D9] |
| CA-053 | T0.3 | unit | `apps/web/app/[...path]/route.test.ts` |
| CA-054 | T3.4, T3.6 | script, e2e | `tests/scripts/spa-brand.test.ts`, `branding.spec.ts` [D8] |
| CA-055 | T3.6 | e2e | `branding.spec.ts` |
| CA-056 | T3.5, T3.6 | SPA unit, e2e | `src/mikogym/footer.test.jsx`, `branding.spec.ts` [PD-05] |
| CA-057 | T0.2, T0.6, T3.6 | SPA suite (CI) | job `spa-suite` |
| CA-058 | T0.2 | unit | `tests/scripts/licensing.test.ts` |
| CA-059 | T4.2 | int, e2e | `media-route.int.test.ts`, `media.spec.ts` [D4] |
| CA-060 | T4.2 | int | same |
| CA-061 | T4.2 | int | same |
| CA-062 | T4.1, T5.2 | int, prod script | `media-bucket.int.test.ts`, upload verification output |
| CA-063 | T1.1, T1.3, T1.8 | unit, int | `csrf.test.ts`, `csrf-guard.test.ts`, `data.int.test.ts` |
| CA-064 | T1.1, T1.3 | unit | same |
| CA-065 | T1.1, T1.3 | unit | same |
| CA-066 | T1.1, T1.3 | unit | same |
| CA-067 | T1.1, T1.3 | unit | same [D1] |
| CA-068 | T1.3 | unit | `read-json-body.test.ts` |
| CA-069 | T1.3, T1.8 | unit, int | same, `data.int.test.ts` [D3] |
| CA-070 | T4.2 | int | `media-route.int.test.ts` [D14] |
| CA-071 | T1.4, T1.6, T1.7, T1.8 | int | `session-store.int.test.ts`, callback, `config-me-logout.int.test.ts`, `data.int.test.ts` [D10] |
| CA-072 | T1.8 | int | `data.int.test.ts` (stored-size 413) |
| CA-073 | T1.5 | int | `oidc-start.int.test.ts` (per-address throttle, Vercel header only; consumed flow still counts within 60 s) [RB3-01] |
| CA-074 | T1.8 | int | `data-concurrency.int.test.ts` (first write, baseRev 0) |
| CA-075 | T4.2 | int, e2e | `media-route.int.test.ts`, `media.spec.ts` (Range 206) |
| CA-076 | T2.2 | int, unit | `account-delete.int.test.ts` (discard 404) |
| CA-077 | T2.1 | int | `oidc-reauth.int.test.ts` (reauth guards) |
| CA-078 | T1.6 | int | callback (flow claimed before `error`) |
| CA-079..CA-083 | T1.5, T1.6, T0.3, T1.8 | int, unit | `provider`, `token`, `/api/health`, DB-down 503, unknown `/api` 404 [D15] |
| CA-084 | T5.4 | script | `tests/scripts/backup-drill.test.ts` |
| CA-085 | T5.1, T5.4 | unit | keepalive test |
| CA-086 | T0.5, T1.8 | int | schema test, `data.int.test.ts` (rev poll never selects state; wid equals stored `_wid`) [RA-01/RB-01] |
| CA-087 | T2.1 | int | `oidc-reauth.int.test.ts` (fresh identity admission) [RA-04/RB-02] |
| CA-088 | T1.5 | unit, int | `client-address.test.ts`, `oidc-start.int.test.ts` (/64 bucket, IPv4-mapped) [RA-06/RB-03] |
| CA-089 | T1.5 | int | `oidc-start.int.test.ts` (flood never refuses; pruning; a 1-row address's in-flight flow survives a many-/64 flood) [RA-06/RB-03] [RB3-02/RA3-01] |
| CA-090 | T1.4, T1.6, T2.1 | int | `session-store.int.test.ts`, callback, `oidc-reauth.int.test.ts` (revocation, no revival; never-resolved session of a removed e-mail revoked by any refusal) [RA-05] [RA3-03] |
| CA-091 | T5.1, T5.4 | unit | keepalive test (null `last_backup_at` is stale) [RB-06] |

CA-070..CA-091 numbering is provisional until the SRS 0.2 gate (T0.7).

No CA is deferred. RNF coverage: RNF-001 (T5.1, T5.3), RNF-002 (T1.8: "RNF-002 a 3,900,000-byte state round-trips PUT/GET" and "RNF-002 a write whose stored form (after put-back/merge) exceeds the cap answers 413 and the row is identical"), RNF-004 (all e2e), RNF-005 (T0.5), RNF-006 (T0.5, T1.4, T5.1, T5.4), RNF-007 (T1.6, T1.8, T2.2), RNF-008 (T1.3, D3), RNF-009 (T0.1..T0.6), RNF-010 (T0.2, T3.5), RNF-011 (T0.2, T3.x).

## 11. Risks with verified findings

| Risk | Finding (source) | Impact | Mitigation |
|---|---|---|---|
| PD-01 body cap | Vercel request **and** response body 4.5 MB; the 20 MiB beta needs Pro 4 GB ([limits](https://vercel.com/docs/functions/limitations)) | A state above ~4.4 MB cannot be pushed (Vercel 413 `FUNCTION_PAYLOAD_TOO_LARGE`) or pulled (GET/409 bodies) | D3: `MAX_BODY = 4,000,000` bytes, our own 413 `body too large`. The SPA toasts any 413 (`useStore.js:923-927`). Amend RNF-002/RNF-008 (4 MB test becomes 3,900,000 bytes). Alternative: stream GET/409 (streamed responses are exempt) and keep 4.5 MB in; rejected as more complex for no family-size gain |
| PD-04 storage | 1 GB storage, 50 MB per file, 5 GB egress + 5 GB cached ([pricing](https://supabase.com/pricing)) | 215 MB / 13,108 files fits (21%). Egress is fine if the SW caches media | D4 proxy keeps the SW cache working. With 302, media never caches (F3) |
| PD-04 pausing | Free projects pause after 1 week of low database activity; restorable for 1 year ([pausing](https://supabase.com/docs/guides/platform/free-project-pausing)) | A skipped week means sign-in and sync fail until a manual restore | D5: daily Vercel cron (Hobby allows once per day) doing one tiny DB write. Or accept the risk with a manual restore runbook |
| Backups | Free plan: no automatic backups ([pricing](https://supabase.com/pricing)) | SRS 6.2 "copias de Supabase del plan gratuito" is false | D5 / T5.4: weekly `pg_dump` via the Supabase session pooler in GitHub Actions, `age`-encrypted to a committed public key (private key offline with the owner), encrypted artifact only; 60-day schedule-disable mitigated by a self-enable step plus a backup-age check on the daily cron; restore drill proven in tests |
| Hobby limits | 1M invocations, 4 CPU-h, 10 GB origin transfer, 300 s, 250 MB bundle ([Hobby](https://vercel.com/docs/plans/hobby)) | Rev poll of 120/h per open device × 4 people × 2 devices × 3 h/day × 30 days ≈ 86k/month, plus media | Within limits. Keep the SPA static (no function per boot) and exclude SPA/vendor from tracing (T5.1) |
| Deployment size | Static output has no file cap on Git builds; the 100 MB upload cap is CLI-only; 45 min build ([limits](https://vercel.com/docs/limits)) | ~25 MB i18n chunks are fine | Measure SPA build time in T0.3; deploy through Git, not the CLI |
| Upstream layout | F1 | Removing native dirs breaks at least 39 tests | D6 |
| Patch-test conflicts | F8 | Silent test edits forbidden | D7 env gating |
| OIDC semantics | F7 | CA-008 unmeetable as written | D2 + T1.5 spike |
| Concurrency | ADR 0005 | Lost writes across Vercel instances | Row lock + deterministic race tests (T1.8) |
| Two Vitest majors | F2 | Shared config impossible | Separate job (D12) |
| Name collisions | Concurrent first logins | Duplicate names | `name_key unique` + advisory lock (T1.6) |

## 12. Owner decisions (spelled out)

| ID | Question | Context | Options (recommendation first) |
|---|---|---|---|
| D1 | Keep CA-067 (mutating request with neither `Sec-Fetch-Site` nor `Origin` passes)? | Upstream allows it for curl/scripts (`api/server.js:906-909`). mikogym has no non-browser clients (no Bearer, no tokens). Browsers send `Origin` on every mutating request, and Safari 16.4+ sends `Sec-Fetch-Site` | (a) Keep as SRS says (parity, low risk). (b) Tighten: 403 when both are absent; CA-067 flips, scripts must send `Origin` |
| D2 | Re-word CA-008 | Supabase owns Google's `state`/`nonce` and PKCE (F7) | (a) CA-008 asserts Supabase authorize URL with `code_challenge_method=s256`, our app `state` (in `redirect_to` if the T1.5 spike passes, else the flow cookie) and the flow cookie; drop `nonce`. (b) Talk to Google directly with our own PKCE/nonce (drops Supabase Auth, contradicts ADR 0004) |
| D3 | Body cap | F4 | (a) 4,000,000 bytes, amend RNF-002/008. (b) Keep 5 MB in code knowing Vercel cuts at 4.5 MB (an untested path) |
| D4 | Reopen PD-03: 302 or proxy? | SW never caches redirected media (`sw.js:117-120`), so there is no offline media, an invocation per view and a CSP widening | (a) Session-checked same-origin proxy (no public or hotlinkable URL, CORP same-origin, SW cache works). (b) Keep 302 and accept no offline media. (c) 302 + patch sw.js (touches `sw-media.test.js`) |
| D5 | Supabase pause and backups | F5 | (a) Daily cron keep-alive + weekly `pg_dump` Action. (b) Keep-alive only. (c) Neither, with a manual restore runbook. ADR 0008 "no cron" would change in (a) and (b) |
| D6 | Vendored layout | F1 | (a) `vendor/opengym/{frontend,api,...}` with native dirs kept as inert fixtures (amend ADR 0001, the literal "vendor/opengym-frontend" and "removed"). (b) Remove them and approve excluding the ≥39 + 66 affected tests |
| D7 | Patch strategy | F8 | (a) Gate every patch behind `VITE_MIKOGYM=1`; 0 upstream test edits. (b) Patch unconditionally, which needs approval to change: `Login.oidc.test.jsx:75-80`, `Settings.passkeys.test.jsx`, `OidcAccount.test.jsx`, and for D8-b `sw.test.js:25`, `sw-media.test.js:14-15`, `sw-lazy.test.js:81`, `push.test.js:232,238` (exact list confirmed by run) |
| D8 | SW cache names in CA-054 | Invisible to users, pinned by 4 upstream tests | (a) Keep `opengym-*` names; drop them from CA-054. (b) Rename at build (gated plugin) |
| D9 | Login button wording | SPA es reads "Iniciar sesión con Google" (`es.js:4754`) | (a) Amend CA-052 / CU-001 to that wording. (b) Gated override of the es string (risk: i18n completeness tests) |
| D10 | Allow-list removal | SRS silent | (a) Revoke on next request: store the admitted e-mail on the session and re-check `ALLOWED_EMAILS` per request. (b) Keep sessions until expiry or logout |
| D11 | Data model additions | SRS 6.2 lists 3 tables | Approve `oidc_flows`, `profiles.auth_user_id`, `profiles.name_key` (needed for single-use state, account delete, CA-024 atomicity) |
| D12 | SPA suite runner | F2 | (a) Separate CI job on upstream `npm ci` + Vitest 4. (b) Force the SPA onto root pnpm/Vitest 5 (versions drift from upstream) |
| D13 | Region | Same region for Vercel and Supabase (ADR 0008) | Pick R (e.g. `sa-east-1` / `gru1`, or `us-east-1` / `iad1`) |
| D14 | `/exercise-media/*` without a session | No CA | (a) 401 (proposed CA-070). (b) 404 |
| D15 | Missing CAs | `throttled`, `provider`, `token`, `/api/health`, `/api/activity` 404, DB-down 503, unknown `/api` 404 are tested as `RF-xxx` | Approve adding CA-070+ in SRS 0.2 |
| PD-02 | 4 family e-mails | Env only | Provide at A2 |
| PD-05 | Public repo URL | Needed by T3.5 | Confirm `github.com/<owner>/mikogym` |
| Brand licence | ADR 0009 open item | `brand/` licence | AGPL-3.0, CC BY-NC, or all rights reserved |

### 12.1 Resolution (orchestrator, 2026-11-26; plan + resolutions APPROVED by owner 2026-11-26)

Technical decisions taken by the orchestrator under the owner's lightweight-process rule; owner-only items are marked.

| ID | Resolution | Reason |
|---|---|---|
| D1 | (a) keep upstream CSRF parity (CA-067 as written) | Browsers always send `Origin`/`Sec-Fetch-Site` on mutations; parity keeps the contract doc true |
| D2 | (a) reword CA-008: Supabase authorize URL with S256, app `state` + flow cookie, no `nonce`. Addendum [A-05]: reauth sends `prompt=select_account` (Google rejects `prompt=login`) plus fresh PKCE; this proves the browser can still complete a Google sign-in as the same subject, not a fresh password entry (weaker than upstream `max_age`/`auth_time`) | Keeps ADR 0004 (Supabase owns the Google exchange). **T1.5 spike outcome (2026-11-27, local GoTrue):** `state` travels in `redirect_to=<ORIGIN>/api/oidc/callback?state=<state>`. Local GoTrue `/authorize` accepts the query form and `/verify` redirects back with the query preserved (`?state=` kept, `#error=` appended); an off-list host (`evil.test`) falls back to `site_url`. Local GoTrue allows any loopback port, so it cannot prove the `callback**` glob path-by-path; that last proof needs real Google and is a production-smoke item (T5.3). Fail-closed fallback: if GoTrue ever drops the query, the callback sees no `state` and answers `oidc-error=state`, and the flow cookie stays the mandatory binding either way. |
| D3 | (a) 4,000,000-byte cap with 413 (SPA already toasts, `useStore.js:923`); amend RNF-002/008 | Vercel hard limit 4.5 MB on request and response |
| D4 | (a) session-checked same-origin proxy; PD-03 amended | Keeps "no public/hotlinkable URL" AND offline media via the SW cache; 4 users fit Hobby bandwidth |
| D5 | (a) daily keep-alive (`keepalive` table) + weekly `pg_dump` GitHub Action, age-encrypted, session pooler (T5.4); amend ADR 0008 | Free plan pauses after 7 idle days and has no backups; a family's history must not be lost |
| D6 | (a) `vendor/opengym/{frontend,api,...}`, native dirs kept as inert fixtures, not built; amend ADR 0001 | Removing them breaks 105 upstream tests (immutable-tests rule) |
| D7 | (a) every patch behind `VITE_MIKOGYM=1`; zero upstream test edits | Immutable-tests rule; our own tests cover mikogym behaviour |
| D8 | (a) keep `opengym-*` SW cache names; drop from CA-054 | Invisible to users, pinned by 4 upstream tests |
| D9 | (a) CA-052/CU-001 use the SPA's "Iniciar sesión con Google" | Upstream string, no i18n override |
| D10 | (a) re-check `ALLOWED_EMAILS` per request via `app_sessions.admitted_email`; removal revokes on next request (needs a Vercel redeploy after the env change); new CA-071; a refused identity or a session dropped for a removed e-mail also has its sessions revoked (`revoked_at`), so re-adding the e-mail does not revive them (CA-090, [RA-05]) | Fail-closed access control |
| D11 | Approved: `oidc_flows`, `profiles.auth_user_id`, `profiles.name_key` | Single-use state, account delete, CA-024 atomicity |
| D12 | (a) separate CI job on upstream `npm ci` + Vitest 4 | No version drift from upstream |
| D13 | Same region as the existing mikotareas Supabase project; confirmed at P5 | One region for the suite |
| D14 | (a) 401 without a session (new CA-070) | Consistent with the API |
| D15 | Approved: add CA-070+ in SRS 0.2 | Every tested behaviour gets a CA id |
| PD-05 | `github.com/indoor-solutions/mikogym` (same org as mikotareas) | Owner authorized A1 (create public repo), 2026-11-26 |
| Brand licence | `brand/` all rights reserved (family mark); code stays AGPL-3.0 | Owner decision, 2026-11-26 |

## 13. Owner authorization checklist (bundled)

| Bundle | When | Item | Why only the owner |
|---|---|---|---|
| A1 | Before T0.6 | Create a public GitHub repo `mikogym` under the chosen account/org; allow the push of `main` | Account action, publishing |
| A2 | Before T5.2 | Create the hosted Supabase free project in region R (D13) and hand over the project ref; executor links via CLI | Account/consent |
| A2 | Before T5.2 | Google Cloud console: OAuth client (Web) with redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`; give client id/secret to Supabase Auth yourself | OAuth console, credentials |
| A2 | Before T5.2 | Supabase Auth URL config: Site URL + redirect URLs (executor can do it via the Management API if you grant a token) | Settings change |
| A2 | Before T5.2 | Vercel: import the repo as a Hobby project, then paste the secret env vars (`DATABASE_URL`, `SUPABASE_SECRET_KEY`, `ALLOWED_EMAILS`) yourself | Secrets, account |
| A2 | Before T5.2 | DNS: CNAME `mikogym.indoorsolutions.cloud` to `cname.vercel-dns.com` (or the record Vercel shows) | DNS |
| A2 | Before T5.2 | Approve the media upload of 215 MB to the hosted bucket | Data publication under NOTICE terms |
| A2 | Before T5.4 | Generate the `age` key pair (`age-keygen`), keep the PRIVATE key offline, hand only the public key (`age1...`) to be committed at `backup/age-recipient.pub` | Key custody |
| A2 | Before T5.4 | Add the GitHub repository secret `BACKUP_DATABASE_URL` (Supabase SESSION pooler string, port 5432); enable Vercel failed-cron notifications | Secrets, account |
| A2 | T0.7 | Approve SRS 0.2 | Requirements baseline |
| A3 | T5.3 | First real Google sign-in on iPhone (each family member), plus one real-Google reauth step | Credentials |

## 14. Dependencies

```
T0.1 -> T0.2 -> T0.3 -> T0.4 -> T0.5 -> T0.6 [GATE P0, needs A1] -> T0.7 [SRS 0.2 GATE, owner approves; must precede T1.5]
T1.1, T1.2 (parallel, domain) -> T1.3 -> T1.4 -> T1.5 [D2] -> T1.6 -> T1.7 -> T1.8 [D3] -> T1.9 [GATE P1]
T2.1 -> T2.2 ; T2.3 (independent) [GATE P2]
T3.1 [D7] -> T3.2 [D9] -> T3.3 -> T3.4 [D8] -> T3.5 [PD-05] -> T3.6 [GATE P3]
T4.1 -> T4.2 [D4, D14] [GATE P4]
T5.1 [D5, D13] -> T5.2 [A2] -> T5.4 [A2] -> T5.3 [A3] [GATE P5]
```

The P3 SPA patch work (T3.1-T3.5) depends only on T0.x and can run after P0 in a separate worktree if the owner approves parallel writers; the default is sequential. Task count: 31 (P0 7, P1 9, P2 3, P3 6, P4 2, P5 4).

*DO THIS*
1. Answer D2, D3, D4, D6, D7: they block P0/P1 design. Reply as `D2:a D3:a ...`.
2. Answer D1, D5, D8-D15 and PD-05 before their phases.
3. Grant A1 (public GitHub repo) so the P0 gate can close.
4. Approve this plan for plan judges, then atlas executes P0.

## 15. Plan-judgment round 1 amendments

Every row is a confirmed finding applied to this plan. Tests were only ADDED or made stricter. Four pre-existing test lines were retargeted because the confirmed design finding changed the behaviour they pin; each was replaced by an equal-or-stricter assertion (marked `retargeted` in the task): T0.5 CA-041 (generated column became text + int column, with an extra same-UPDATE assertion), T1.5 `prompt=login` (became `prompt=select_account` and never `prompt=login`), T2.1 reauth `prompt=login` (same), T3.1 SCF-050 (constant became a function, with two added assertions).

| Finding | What changed | Where |
|---|---|---|
| A-04/B-01 | `profile_state.state` is `text` (exact JSON text, upstream `server.js:564-566`); `rev` is an int written in the same UPDATE; tests "GET returns the stored document byte-identical (key order preserved)" and "a state containing \u0000 ... stores and reads back"; F10 row updated | §2 F10, §3.6, T0.5, T1.8 |
| A-01/B-02 | `app_sessions.admitted_email text not null` set at callback; `resolve` returns null when no longer in `ALLOWED_EMAILS`; HTTP tests on `/api/me`, `/api/data`, `/api/data/rev`, `/api/config`; redeploy note; new CA-071 for SRS 0.2 | §3.6, T0.5, T1.4, T1.6, T1.7, T1.8, T0.7, §12.1 D10 |
| A-02/B-03 | New T5.4 (age-encrypted weekly backup via session pooler, client >= server, committed public key, 60-day mitigation, restore drill); `keepalive` table in migration 0001; daily touch; owner items (age key pair, repo secret, Vercel cron notifications) | §3.6, T0.5, T5.1, T5.2, T5.4, §11, §12.1 D5, §13, §14 |
| A-03/B-06 | In-transaction 413 when stored response body `{state: forClient(next), rev}` exceeds 4,000,000 bytes; tests added; §10 RNF-002 claim now names them; CA-072 | T1.8, §10, T0.7 |
| A-06/B-04 | Throttle per client address (first hop of `x-forwarded-for` / `x-real-ip`, hashed, `oidc_flows.client_hash`); separate global row cap; test "throttling address A does not throttle address B"; CA-073 | T1.5, T0.5 (column), T0.7 |
| A-08/B-05 | `withLockedState` always `select ... from profiles ... for update` first, then reads state, one tx; test "concurrent first writes on a missing row with baseRev 0: exactly one 200, one 409"; CA-074 | T1.8 |
| A-07/B-08 | `pg_advisory_xact_lock` only; SAVEPOINT (or outside tx) on unique-violation retry; local pooler enabled (port 55629, transaction mode, `prepare:false`) and CA-024 / CA-033 files run through it, fallback stated | T0.5, T1.6, T1.8 |
| A-10/B-07 | Media proxy Range support (206, `Accept-Ranges`, `Content-Range`, 416); integration test and WebKit e2e with the service worker blocked; CA-075 | T4.2 |
| A-16/B-09 | `isMikogym()` function evaluated at call time; `vi.stubEnv` then `vi.resetModules()` then dynamic `import()` helper; control assertion in each test | T3.1, §7 intro |
| A-15/B-10 | CA-019 e2e enumerates Home, workout start/finish, Plan/routine edit, Library, Stats, Settings > Account, Reminders/Notifications, Data/backup before asserting | T1.9 |
| A-13/B-11 | HTTP assertions: revoked, expired, deleted-profile cookies get 401 `{error:'not signed in'}` on `/api/me` and `/api/data` (placed in T1.7 and T1.8, where the routes first exist; cross-referenced from T1.4) | T1.4, T1.7, T1.8 |
| A-05 | Reauth uses `prompt=select_account` plus fresh PKCE; weaker-than-upstream caveat recorded in D2; real-Google reauth step in production smoke | T1.5, T2.1, §12.1 D2, T5.3, T0.7 |
| A-09 | Discard tolerates admin 404; other admin errors 503 with zero mutation; tests "auth user already absent → 200 and rows deleted" and adapter 404-vs-other test; CA-076 | T2.2 |
| A-11 | Reauth callback requires the current session still valid for `flow.uid` and re-checks the allow-list (upstream `routes.js:218-229`); tests after logout-all and after allow-list removal; CA-077 | T2.1 |
| A-12 | Callback claims the flow BEFORE reading `error` (upstream `routes.js:188-200`); forged-callback test; CA-078 | T1.6 |
| A-14 | New T0.7 SRS 0.2 amendment (CA-008, CA-052, CA-054, RNF-002/008, PD-03, reauth prompt, CA-070..CA-085) with owner approval gate before T1.5 | T0.7, §10, §13, §14 |
| B-12 | `dev:spa` sets `API_ORIGIN=$ORIGIN`; `build:spa` passes `--emptyOutDir` | §3.2, §3.3 |
| B-13 | F10 citation: GET /api/data at `server.js:3139`; validatePut at `3181-3204`; `NO_LEAK` at `routes.js:63-64` (T1.2 citation `3195-3203` widened to `3181-3204`) | §2 F10, T1.2 |

Notes for the re-judge:
- Task count is now 31 (T0.7 and T5.4 added).
- New CA ids CA-070..CA-085 are provisional until SRS 0.2 is approved (T0.7).
- Not verifiable offline here: the local pooler port behaviour (the mikotareas precedent ships the pooler disabled at 55429, `supabase/config.toml:44-50`); T0.5 states the CI fallback explicitly.

## 16. Plan-judgment round 2 amendments

Tests were only ADDED or made stricter. Two pre-existing T1.5 lines were retargeted because the confirmed finding changed the behaviour they pin (marked `retargeted` in the task): "the address is the first hop of x-forwarded-for, else x-real-ip" (now trusts only Vercel's header and ignores forged ones, a stricter assertion) and "the global oidc_flows row cap answers throttled" (the refusing cap is replaced by pruning; the replacement asserts a flood never refuses a start). New CA ids continue after CA-085: CA-086..CA-091 (provisional, added to T0.7 and section 10).

| Finding | Change | Location |
|---|---|---|
| RA-01/RB-01 | `profile_state.wid text null` written in the SAME UPDATE as `state` and `rev`; `/api/data/rev` selects only `rev, wid`, never `state`; tests "RF-005 /api/data/rev never selects state" (query-text assertion and a 3,900,000-byte state whose poll is < 1 KB) and CA-041 extended (wid equals stored `_wid` after every write, null when absent); CA-086 | §2 F10, §3.6, T0.5 (schema test), T1.8 (repository, tests), T0.7, §10 |
| RA-02/RB-02 | Dump step: `shell: bash`, `set -euo pipefail`, `tee >(wc -c ...) >(grep -c COPY public.profile_state ...)` size (min 1,000 bytes) and header checks with no plaintext on disk; `last_backup_at` updated only by a later success-gated step after dump, check and upload; lint test "RNF-006 the dump step runs with pipefail and last_backup_at is updated only after a successful dump and upload" | T5.4 |
| RA-04/RB-02 | Reauth callback runs allow-list admission on the FRESH Google identity (verified e-mail); failure gives `oidc-error=group`, no session; new session's `admitted_email` is the fresh verified e-mail; tests "reauth whose fresh Google email is unlisted or unverified mints no session (group)" and fresh `admitted_email`; CA-087 | T2.1, T0.7, §10 |
| RA-06/RB-03 | Port of upstream `limitAddress` (IPv4-mapped to IPv4, IPv6 by /64); trust only `x-vercel-forwarded-for` on Vercel (Vercel overwrites XFF and x-real-ip, but they are ignored here), last XFF entry off Vercel for loopback dev/CI only; refusing global cap replaced by pruning (expired/used deleted at every start, oldest unused deleted above 5,000, never refuses; justified in T1.5); tests "two addresses in one /64 share a bucket", "an IPv4-mapped address throttles with its IPv4", "flooding from many /64s does not refuse a new start from a fresh address"; CA-088, CA-089 | T1.5, T0.7, §10 |
| RA-05 | When the callback refuses an identity as `group` (T1.6 step 4, T2.1) or `resolve` drops a session for a removed e-mail (T1.4), `revoked_at` is set on that profile's sessions (resolve scopes it to sessions whose `admitted_email` is no longer listed, so a same-profile session under another still-listed e-mail survives, CA-005); test "re-adding a removed email does not revive a session that was refused"; CA-090 | §3.6, T1.4, T1.6, T2.1, §12.1 D10, T0.7, §10 |
| RA-03 | PUT row of the fail-closed table: `select ... from profiles ... for update` FIRST, then read `profile_state` (matches T1.8 `withLockedState`) | §3.7 table |
| RB-05 | `pooledDatabaseUrl()` helper throws when `DATABASE_URL_POOLED` is missing (test "SCF-040 pooledDatabaseUrl() throws ..."); CI derives `DATABASE_URL_POOLED` (Supavisor 55629, transaction mode, `prepare:false`) and reruns the CA-024 and CA-033 files through it, failing on an empty variable; pooled run added to T1.8 Verify and Done; T1.6 Verify cross-referenced | T0.5, T0.6, T1.6, T1.8 |
| RB-06 | Restore drill: data-only dump, `supabase db reset`, truncate app tables, then `age -d ... | psql -v ON_ERROR_STOP=1 --single-transaction` (exact commands given, justified: schema stays owned by the migrations); `last_backup_at IS NULL` is stale (keepalive 503); tests: restore drill row counts equal, "null last_backup_at is stale"; CA-091 | T5.4, T5.1, T0.7, §10, §11 |
| RA-07 | Every "3.9 MB" is now 3,900,000 bytes (T0.7 SRS wording and its test, T1.8 test, §10, §11); no "3.9 MB" remains | T0.7, T1.8, §10, §11 |
| RB-07 | CA-011/CA-012 rows in §10 point to T1.4, T1.7, T1.8 and the HTTP test files (T1.4 kept); "Three" corrected to "Four" retargets in §15 | §10, §15 |
| New CA ids | CA-086..CA-091 appended to the T0.7 SRS 0.2 list; T0.7 test range now CA-070..CA-091; §10 rows added; provisional-numbering note updated | T0.7, §10 |

Notes for the scoped re-judge:
- Task count unchanged at 31.
- CA-090 on `resolve`: revocation is limited to the profile's sessions whose `admitted_email` is no longer listed (a literal "all profile sessions" would also kill a valid session under another still-listed e-mail, contradicting CA-005).
- Section 14 and section 15 are otherwise unchanged; section 15 wording only changed "Three" to "Four".

## 17. Plan-judgment round 3 amendments

Tests were only ADDED or tightened; none removed or weakened. Two existing test lines were reworded stricter (marked in the task): the CA-089 pruning test and the CA-084 single-transaction restore test; the pg_dump lint test name changed from ">=" to "equals" (stricter). No new CA ids.

| Id | Task | Change | New / changed tests |
|---|---|---|---|
| RB3-01 | T1.5 step 3 | Prune deletes only rows with `expires_at < now()` OR (`used_at is not null and created_at < now() - 60 s`); throttle counts ALL rows (used or not) per `client_hash` with `created_at >= now() - 60 s`, so consumed flows keep counting | New: `CA-073 a consumed flow still counts toward the per-address throttle within 60 s`. Tightened: CA-089 pruning test (used flows older than 60 s only) |
| RB3-02/RA3-01 | T1.5 step 3 | Above 5,000 unexpired rows, evict UNUSED rows only, heaviest `client_hash` bucket first, oldest first; victim subquery uses `FOR UPDATE SKIP LOCKED` (no advisory lock exists on `oidc_flows`, so SKIP LOCKED alone); worst-case sentence rewritten | New: `CA-089 a 1-row address's in-flight flow survives a flood from many /64s`. Tightened: CA-089 pruning test |
| RA3-02 | T1.5 address source; T5.2 step 7 | Vercel request-headers citation added; `mikogym` CNAME must be DNS-only (no Cloudflare or other reverse proxy) or the family shares one throttle bucket; executor checks at A2 and reports | None (A2 executor check and report) |
| RA3-03 | T1.4 D10; T1.6 Requirements | Revocation is a GLOBAL best-effort statement `update app_sessions set revoked_at = now() where revoked_at is null and lower(admitted_email) <> all($currentListLowercased)`, run when resolve drops a session for an unlisted e-mail; CA-005 survivor rule preserved. T1.4 Requirements now lists CA-071; T1.6 Requirements now lists CA-071, CA-078, CA-090. A sweep at cold start is optional and NOT planned | New: `CA-090 a never-resolved session of a removed e-mail is revoked when any other profile's session is refused` |
| RB3-03/RA3-04 | T5.4 dump step | `>(...)` process substitutions replaced by named FIFOs (`mkfifo`) with background readers and `wait "$pid_size"` / `wait "$pid_hdr"` (exit codes checked) before `dump.size` / `dump.hdr` are read | Tightened: RNF-006 pipefail lint test now also asserts mkfifo, no `>(`, and both `wait` calls precede the size/header checks |
| RA3-05 | T5.4 | (a) pg_dump client major == hosted server major == `supabase/config.toml` `[db] major_version`; any mismatch fails the job. (b) Truncate and restore run in ONE `psql --single-transaction` call with `ON_ERROR_STOP` | Renamed (stricter): `RNF-006 ... checks pg_dump client major equals server major`; reworded: `CA-084 truncate and restore run in one --single-transaction psql call with ON_ERROR_STOP, so a failed restore leaves the previous rows intact` |
| RB3-04/RA3-06 | T0.5, T0.6, T1.6, T1.8 | `DATABASE_URL_POOLED` derived before the first integration run, built explicitly from the local db password and port 55629 (no reliance on `supabase status -o env`); `pooledDatabaseUrl()` asserts port 55629 and throws otherwise; pooler-claiming tests use `pooledDatabaseUrl()`, are tagged `@pooled`, and are excluded from the direct run; only the pooled run counts as pooler evidence | New: `RNF pooledDatabaseUrl throws when DATABASE_URL_POOLED does not target port 55629` |
| Cosmetic | T1.6 Requirements, section 10 | Requirements line lists CA-071, CA-078, CA-090; section 10 rows for CA-073, CA-089, CA-090 name the new tests | None |

Notes for the scoped re-judge:
- Task count unchanged at 31. SRS and ADRs untouched.
- The direct-run exclusion pattern (`-t '^(?!.*@pooled)'`) and the `@pooled` title tag are the planned mechanism; the executor may use a vitest project/tag equivalent if it preserves "only the pooled run counts as pooler evidence".
