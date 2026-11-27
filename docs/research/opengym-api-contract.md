# openGym API contract that the mikogym backend must honour

Verified against openGym HEAD `e4a68a94c42a3c17cbd560d66ce2e46a7048ab99` (clone read-only). Paths are relative to the repo root; `server.js` = `api/server.js`, `routes.js` = `api/oidc/routes.js`, `useStore` = `frontend/src/store/useStore.js`. Every line below was read in the code; "CORRECTION" marks where the approved brief differed from the code. Line numbers can drift: re-verify at each re-vendoring (ADR 0002).

## 1. Transport rules

| Rule | Behaviour | Source |
|---|---|---|
| JSON bodies | A non-empty body must have `Content-Type: application/json`, else `415 {error:'content-type must be application/json'}`; bad JSON or non-object (null, array, scalar) -> `400 {error:'invalid json'}` | server.js:1017, 1021, 1025 |
| Body cap | 5 MB (`MAX_BODY`) -> `413 {error:'body too large'}` | server.js:140, 1001-1003 |
| Responses | JSON, `Cache-Control: no-store` | server.js:974-977 |
| CSRF (non GET/HEAD/OPTIONS) | If `Sec-Fetch-Site` is present: accept only `same-origin` or `none`. If absent: no `Origin` header -> accept (curl, scripts); `Origin` present -> must equal `ORIGIN` (trailing slashes ignored). Refusal: `403 {error:'cross-origin request refused', code:'origin-mismatch', expected:ORIGIN}` | server.js:885-910, 3746 |
| CORRECTION | Brief said "else Origin must equal ORIGIN". Code also accepts a request with neither header. mikogym keeps the upstream rule (RF-010) | server.js:906-909 |
| Bearer | A valid Bearer skips CSRF; mikogym issues no Bearer tokens, so this branch is dropped | server.js:880-895 |
| Unknown route | `404 {error:'not found'}` | server.js:3730 |

## 2. Session cookie

| Item | Value | Source |
|---|---|---|
| Name | `__Host-gymsid` when `ORIGIN` is https, else `gymsid`; legacy `gymsid` also read and cleared on sign-in | server.js:738-739, 142 |
| Attributes | `Path=/; Max-Age=<SESSION_DAYS*86400>; HttpOnly; Secure (https only); SameSite=Lax` (Strict only if `SESSION_SAMESITE=strict`; mikogym fixes Lax) | server.js:812-818 |
| Lifetime | `SESSION_DAYS` default 90 | server.js:139 |
| Duplicate cookie values under one name | Refused (treated as signed out) | server.js:743-760 |
| Clearing | `Max-Age=0` with same attributes, for both names | server.js:813, 820-822 |
| CORRECTION | Upstream sessions are HMAC-signed tokens (`sign(...)`), with a per-user session version (`sv`) for "sign out everywhere". mikogym replaces this with opaque hashed sessions (ADR 0004); only the cookie contract is kept | server.js:700, 726-730, 2773-2776 |

## 3. Endpoints used by the SPA

### GET /api/config (public)

Read once per boot by `useStore.loadConfig/refreshConfig` (`api('/api/config')` at useStore:1774, cached; `rememberDefaultLang`). Upstream always sends `invite_only`, `allow_guest`, `signed_in`, plus optional blocks (server.js:2555-2590). mikogym response:

```json
{ "allow_guest": false, "signed_in": true, "oidc": {"label":"Google","only":true}, "default_lang": "es" }
```

- `signed_in` = whether `/api/me` would accept this cookie (server.js:2577). When `false` the SPA skips `/api/me` (useStore:2276).
- `allow_guest:false` hides the guest entrance (`guestAllowed`, frontend/src/lib/guest.js:15) and ends a lingering guest on next boot (useStore:2259).
- `invite_only` omitted = falsy (Login.jsx:22). `password_login` absent = off. `media`, `coach`, `shared`, `integrations`, `trainers`, `api_tokens`, `mcp` absent = feature off (server.js:2575-2589). Coach, shared, integrations, trainers blocks are only sent to a session upstream; absent here always.
- `oidc.label` <= 40 chars (config.js:36); `only:true` selects the Google-only login (Login.jsx:79, 121).
- `default_lang` must match `^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})?$` (server.js:124-130).

### GET /api/me

`401 {error:'not signed in'}` or `200 {user:{id, name, admin, oidc?}}` (server.js:2610-2616; `publicUser` server.js:1428). mikogym: `admin:false`, `oidc:true`, no `owner`. `token` renewal applies to Bearer only; omitted. Boot reads it at useStore:2277.
CORRECTION/NOTE: upstream makes the first user admin only when `FIRST_USER_ADMIN` is on (default off; server.js:85, 88-93), so `admin:false` is consistent with defaults.

### POST /api/logout

`200 {ok:true}` plus clearing cookies, also without a session (no-op). `provider_logout` only with `OIDC_LOGOUT`; omitted (server.js:2761-2767). SPA call: useStore:2057.

### POST /api/logout/all

`401 {error:'not signed in'}` without session; else revoke every session of the user, `200 {ok:true}` + clearing cookie (server.js:2773-2788). SPA call: useStore:2123.

### POST /api/account/delete

Body `{name, provider:true}` (SPA: useStore:2139; `provider:true` set by PasswordAuth.jsx:286). Order of checks (server.js:2804-2828):
1. no session -> `401 {error:'not signed in'}`;
2. `body.name` not a string or `trim() !== user.name` -> `400 {error:'type the account name to confirm', code:'confirm-name'}`;
3. (last admin -> 409 `last-admin`; not applicable, admin is always false);
4. `provider:true` without a provider sign-in within 5 min -> `403 {error:'sign in with your provider again first', code:'reauth-required'}` (server.js:1529-1533; window `PROOF_WINDOW_MS` = 5 min, routes.js:21). The SPA reacts by `startWebSignIn('reauth')` (PasswordAuth.jsx:268);
5. success: remove the account and all its data, `200 {ok:true}` + clearing cookie.
The proof is the session's own "signed in at" stamp (5th session field, server.js:729; `providerProof` routes.js:100-103). mikogym stores it in `app_sessions.provider_auth_at`.

### GET /api/account/passkeys

Must answer `200 {passkeys:[], password:false, lastWayIn:<bool>}` for a signed-in user, 401 otherwise (server.js:1937-1942, 1990-1994). Called by `DeleteAccountSheet` (`frontend/src/components/DeleteAccount.jsx:48`) and by Settings' `usePasskeys` (views/Settings.jsx:187). Use `lastWayIn:true` (no way in except Google). Other `/api/account/*`, `/api/login/*`, `/api/register/*`, `/api/pair/*`, `/api/device-link/*`, `/api/watch/*`, `/api/oidc/link`, `/api/oidc/unlink`, `/api/oidc/app/redeem` are not implemented (404); the UI rows that call them are hidden (ADR 0002).

### GET /api/data

`401`, `503 {error:'state unreadable'}`, or `200 {state:<doc>|null, rev:n}`. New user: `{state:null, rev:0}`. The document is returned without the server notes `_unstamped` and `_prior` (`forClient`, server.js:274-278) (server.js:3133-3141). Calls: useStore:1326, 1349, 1643, 1668, 1890.

### GET /api/data/rev

`401` or `200 {rev:n, wid?:string}` (`wid` only when the document has `_wid`) (server.js:3147-3152). Polled every `POLL_MS` = 30 s while open and signed in (useStore:84, 802, 814).

### PUT /api/data

Body `{state, baseRev?, baseWid?, stamped?}` (SPA: useStore:878-881; push debounce 1500 ms, useStore:770). Handler server.js:3177-3226:

| Step | Rule | Answer |
|---|---|---|
| auth | no session | 401 `not signed in` |
| shape | `state` missing / not object | 400 `state required` |
| shape | no key other than `_rev`/`_ts` | 400 `state required` |
| shape | `state` is an array, or `workouts` / `routines` present but neither array nor null/absent | 400 `invalid state` |
| sanitize | `workouts` and `routines` entries that are not plain objects are dropped, not refused | |
| conflict | `baseRev != null && baseRev !== curRev`, or `baseRev != null && typeof baseWid==='string' && cur._wid && baseWid !== cur._wid` | `409 {error:'conflict', rev:curRev, state:forClient(cur)}`, nothing written |
| stored unreadable | | 503 |
| commit | `commitState` (below) | `200 {ok:true, ts, rev, wid}` |

`commitState` (server.js:530-584): deletes `state.active`; keeps stored `resetAt`/`resetIds` when the stored `resetAt` is newer (monotonic); runs `stampPut(cur, state, {overRead, stamped, report})` where `overRead = baseRev != null && baseRev === curRev`; sets `_rev = curRev + 1`; `_wids` = previous `_wids` + previous `_wid`, strings only, last 50 (`WID_KEEP`, server.js:243); `_wid` = 8 random bytes hex. `stampPut` RangeError (nesting) -> 400 `invalid state`.
CORRECTION 1: when a non-stamping writer (`stamped !== true`) had content put back by `stampPut` (`report.changed`), the stored `_rev` is `curRev + 2`, while the response still says `rev: curRev + 1` (server.js:549-557, 583). The brief's "_rev = cur+1" is the common case only; the `+2` is deliberate (the writer re-reads on its next poll). mikogym replicates it.
CORRECTION 2: `ts` in the response is the state's own `_ts` as sent by the client (or null); the server does not set `_ts` in `commitState` (server.js:583). Only `writeStateAs` (trainer writes, not in mikogym) sets it.
`stampPut` (api/sync-stamps.js:589) is stateful: it reads the stored `_unstamped` and `_prior` and writes new ones, so these keys must be persisted in the `state` jsonb and stripped only on read (`forClient`). The upstream file is reused unchanged (ADR 0005). Client merge: `frontend/src/lib/sync-merge.js` (client side).
Atomicity: upstream relies on one synchronous read-compare-write in a single process (server.js:3216-3218 comment). mikogym must do the compare-and-write in one SQL transaction with a row lock (`select ... for update`), because Vercel runs concurrent instances (ADR 0005).

### Silent degradation

| Call | Where | Behaviour when 404 |
|---|---|---|
| `POST /api/activity` | views/Workout.jsx:2670, beacons 2689, 2705 | `.catch(() => {})`, silent |
| `GET /api/push/public-key`, `/status`, `POST /subscribe`, `/test`, `/rest-timer` | lib/push.js:57, 84, 119, 134 | Called only on user action (enable reminders) or when a subscription exists; NOT silent: `enablePush` throws into the UI. Not verified that Settings hides the push row; treat as a patch candidate (ADR 0002) |
| Feature-gated calls (`/api/coach/*`, `/api/integrations`, `/api/sharing`, `/api/trainer*`, `/api/tokens`, `/api/calendar`, `/api/media/*`) | lib/coach-api.js:86, views/Integrations.jsx:48, lib/sharing-api.js:12, lib/trainer-api.js:17, lib/api-tokens.js:15, 46 | Gated by `/api/config` keys; not verified call-by-call that every one is unreachable with the minimal config. Verify with the upstream test suite plus a network-trace e2e (SRS RF-003) |
| `/api/health` | lib/api.js:275, 296 | Used only by the connection probe for a custom server URL (mobile/server picker); not part of the web boot. Implement a trivial `200 {ok:true}` to be safe |

## 4. OIDC contract (routes.js)

Upstream: authorization code + PKCE S256, fresh `state`, `nonce`, verifier and a flow cookie (routes.js:1-8, 137-190).

### GET /api/oidc/start?mode=web|reauth

- `mode` default `web`; values other than `web|app|link|reauth` -> `400 {error:'unknown mode'}` (routes.js:140). mikogym supports `web` and `reauth` only (others -> same 400).
- Flow cookie `__Host-gymoidc` (https) / `gymoidc`: `Path=/; Max-Age=600; HttpOnly; Secure (https); SameSite=Lax`, value = random binding whose SHA-256 is stored with the flow (routes.js:60-61, 170, 187). Flow TTL 10 min (routes.js:17). The cookie ties the callback to the browser that started it.
- `reauth`: requires a session whose user is OIDC-linked, else redirect with `link-expired` (routes.js:159-164); adds `prompt=login` (routes.js:181); the ID token must be younger than 5 min (`maxAgeSec`, routes.js:121).
- Throttled start -> redirect with `throttled` (routes.js:154).
- Provider unreachable -> redirect with `provider` (routes.js:168).
- Responses are `302` with `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer` (routes.js:64-65).

### GET /api/oidc/callback

Unknown/used/expired `state`, or missing/mismatching flow cookie -> `oidc-error=state` (routes.js:186-195). Provider `error=access_denied` -> `cancelled`, other -> `provider` (routes.js:196-201). Token or signature failures -> `token`; others -> `provider` (routes.js:202-213). Success: sets the session cookie, clears the flow cookie, `302`.

| Outcome | Location | Source |
|---|---|---|
| Success, mode web | `<appBase>/?oidc=signed-in#/` | routes.js:72, 264 |
| Success, mode reauth | `<appBase>/?oidc=confirmed#/settings/account` (new session cookie carrying the fresh sign-in time) | routes.js:72, 234 |
| Failure, mode web | `<appBase>/?oidc-error=<code>#/` | routes.js:72-80 |
| Failure, mode reauth | `<appBase>/?oidc-error=<code>#/settings/account` | routes.js:72 |

The SPA reads `oidc`/`oidc-error` once at boot and tidies the address (frontend/src/lib/oidc.js:23-35); `oidc=signed-in` triggers the adopt-profile question (useStore:2268-2290).

### Error codes the SPA words (frontend/src/lib/oidc.js:38-52)

`group`, `link-needed`, `invite`, `disabled`, `cancelled`, `taken`, `already-linked`, `wrong-account`, `link-expired`, `state`, `throttled`, `oidc-only`, `token`; anything else shows "could not be reached" (default branch). CORRECTION: the brief listed 9 codes; the SPA words 13. mikogym emits: `group` (identity not in the allow-list; closest wording: "this server only takes certain groups"), `disabled`, `cancelled`, `state`, `token`, `throttled`, `provider`, `link-expired` and `wrong-account` (reauth only). `link-needed` and `invite` are never emitted.

### First login and naming

- Identity is `(iss, sub)`, never the e-mail (`linkedTo`, accounts.js:34; `identity()` routes.js:93-97). mikogym stores the Google subject.
- New user `{id: rand(12), name: nameFor(claims, nameTaken)}`; `rand(12)` = 12 random bytes base64url = 16 characters (routes.js:24, 249).
- `nameFor` (accounts.js:66-73): first non-blank of `name`, `preferred_username`, `nickname`, e-mail local part; fallback `'Lifter'`; control characters `\u0000-\u001f\u007f` stripped; trimmed; max 36 chars; on collision `base 2`, `base 3`, ... up to 999, then `base + ' ' + 4 base36 chars`. Uniqueness is by `nameKey` (case/accent folding in api/password.js) among users (server.js:1374-1377); mikogym applies it to all profiles.
- Disabled known user -> `disabled` (accounts.js:44-47).

## 5. Frontend touchpoints that must change (patch list input, ADR 0002)

| Touchpoint | Why | Source |
|---|---|---|
| Login with `only:true` still offers "Admin? Use your passkey" when WebAuthn exists | Google only | views/Login.jsx:121-135 |
| Settings account rows: Passkeys, Sign in with {provider} (link/unlink), Device link, Pair the mobile app, Sign out everywhere kept | Endpoints absent | views/Settings.jsx:1397-1402 (OidcRow components/OidcAccount.jsx:22-42) |
| Source link points to upstream repo | AGPL: link to the mikogym source | views/Settings.jsx:1351 |
| Gym visual attribution line and NOTICE link | Must stay | views/Settings.jsx:1352-1355 |
| Title, boot-error strings, `apple-mobile-web-app-title`, theme-color | Brand | frontend/index.html:51-71 |
| Manifest name, short_name, description, icons | Brand | frontend/public/manifest.json |
| Service worker cache names `opengym-rt-__BUILD__`, `opengym-device`, `opengym-media-v1` | Brand; keep the `__BUILD__` stamping (vite.config.js `stampSw`) | frontend/public/sw.js:7, 11, 28 |
| BrandLogo | Logo | frontend/src/components/BrandLogo.jsx |
| `openGym` mentions | 11,077 case-insensitive hits in `frontend/src`, 25 locale files: no blind replace; touch only user-visible brand strings | grep |
| SPA `appBase()` uses `location.pathname` and assumes unknown non-file paths were redirected to the root before boot | The catch-all must `302` non-file paths to `/` | frontend/src/lib/app-base.js:1-30; web/nginx.conf.template:164-176 |
| Router is `HashRouter`; Vite `base: './'` | Client-only SPA served by Next | frontend/src/App.jsx:632; frontend/vite.config.js:111 |
| Build imports upstream `api/coach/core/*` | Must be vendored | frontend/vite.config.js:112-114; frontend/src/components/CoachActions.jsx:1 |

## 6. Exercise media

- 6,554 stills (`catalogue/media/still/*.webp`) + 6,554 clips (`clip/*.mp4`) = 13,108 files, 215 MB (`du -sh`).
- Names match `^\d{4,5}\.(webp|mp4)$` (frontend/vite.config.js:32). SPA URLs are relative `exercise-media/still/` and `exercise-media/clip/` (frontend/src/lib/exercises.js:194-195).
- Licence: root `NOTICE.md:61` ("A non-commercial fork of openGym may keep the unmodified 180 px media together with this notice"); lines 59-60 forbid hotlinking and public CDN use; lines 63-64 ban AI use. Settings attribution must remain (views/Settings.jsx:1352-1355).

## 7. Tests

`find frontend -name '*.test.*'` (excluding node_modules) = 898 files; Vitest `^4.1.12`, happy-dom `^20.14.6` (frontend/package.json:42-45); setup `src/test-setup.js` (vite.config.js:130). React `^19.3.1` (package.json:30).

## Not verified

- Whether every feature-gated call is truly unreachable with the minimal config (see section 3).
- Vercel request body limit versus the 5 MB cap (SRS PD-01).
- Supabase Storage free-tier limits against 215 MB / 13,108 files (SRS PD-04).

*DO THIS*
1. Review corrections in sections 1, 3 and 4 (CSRF no-header case, `_rev` +2, `ts`, 13 error codes).
2. Approve ADR 0002 patch list (section 5) before vendoring.
