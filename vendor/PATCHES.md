# Vendor patches

Every deviation of `vendor/opengym/**` from upstream `e4a68a94` is a numbered row here (ADR 0002).

## Gating rule (D7)

Every patch is gated behind the build flag `VITE_MIKOGYM=1`, so the upstream test suite runs unchanged: zero upstream test edits. An upstream test that a patch would invalidate is listed here and sent to the owner. It is never edited silently (immutable-tests rule).

## Patches

| Id | File | Reason | Upstream ref |
|---|---|---|---|
| V-001 | `frontend/src/store/useStore.stale-sync.test.jsx` | Test-only fix, approved by the owner on 2026-11-27 (exception to the zero-upstream-test-edits rule). The test "a revision check for A answered under B starts no pull and confirms nothing" compared two `Date.now()` reads that can fall in the same millisecond (`expected 1795789114473 not to be 1795789114473`), so it failed at random, also on a clean upstream clone. The patch keeps `Date.now()` strictly after the captured `synced` while B signs in; assertions unchanged. Not gated by `VITE_MIKOGYM` (test file, no runtime effect). | `e4a68a94`, line 207-210 |
| V-002 | `frontend/src/views/settings-pages.js` | Upstream bug fix, approved by the owner on 2026-11-30 (exception to the gating rule, like V-001). In December the Seasonal themes page shows an "Advent calendar" row (`Settings.jsx:1226-1229`) that had no settings-search entry, so upstream's `settings-pages.test.jsx` "every row on a page is in the search" failed every December (CI run 46548606841, `expected [ 'themes: Advent calendar' ] to deeply equal []`). Adds the `SEARCH` entry, offered only when the row is shown (`available('christmas') && adventOpenable()`), plus its import. Not gated by `VITE_MIKOGYM`: the upstream suite runs with the flag unset; no upstream test edited. | `e4a68a94`, `settings-pages.js:12` (import), `:294` (after Festive colors) |
| P0 | `frontend/vite.config.js` | Registers the gated `mikogymBrand` Vite plugin (`...mikogymBrand(process.env)` in `plugins`, plus its import; the plugin's hooks are P3b). Contributes nothing unless `VITE_MIKOGYM=1`, so an upstream build is unchanged. Keeps the two lines `sw-lazy.test.js:77-79` greps for. | `e4a68a94`, `vite.config.js:8` (imports), `:110` (`plugins`) |
| P1 | `frontend/src/views/Login.jsx` | Google-only sign-in (RF-008, CA-052). Gated by `isMikogym()`: the sign-in screen is always the single-provider screen (`ssoOnly`), labelled from `config.oidc.label` with a `Google` fallback so it holds even before `/api/config` answers; no guest entrance; the break-glass "Admin? Use your passkey" block is not rendered. `Login.oidc.test.jsx` is untouched and still green (flag unset). | `e4a68a94`, `Login.jsx:15` (import), `:73` (`canGuest`), `:78-80` (`sso`, `ssoOnly`, `label`), `:130` (break-glass) |
| P2 | `frontend/src/views/Settings.jsx` | Hides the Account rows without an endpoint behind them (RF-007, CA-050): Passkeys, Sign in with provider (`OidcRow`), Add another device (`DeviceLinkRow`). Gated by `isMikogym()`. `Sign out` and `Sign out everywhere` stay. `Settings.passkeys.test.jsx` and `OidcAccount.test.jsx` are untouched and green (flag unset). | `e4a68a94`, `Settings.jsx:1` (import `isMikogym`), `:1397-1399` |
| P6 | `frontend/src/views/Settings.jsx` | Hides the "Pair the mobile app" row (no `/api/pair/*`, RF-007). Same gate and block as P2. | `e4a68a94`, `Settings.jsx:1400-1401` |
| P5a | `frontend/src/views/Settings.jsx` | `NotificationsCard` renders nothing, so the push switch and `enablePush` are not reachable (push is out of v1, RF-008; contract section 3). | `e4a68a94`, `Settings.jsx:1688-1689` |
| P5b | `frontend/src/views/settings-pages.js` | `pageVisible('reminders')` is false on the web build, so the Reminders row, the `/settings/reminders` route (redirects to `/settings`) and its search hits are gone. Imports `isMikogym` at `:12`. | `e4a68a94`, `settings-pages.js:12` (import), `:87` (`reminders`) |
| P3a | `frontend/src/components/BrandLogo.jsx` | Brand lockup (RF-008, CA-054, D8): in the mikogym build `BrandLogo` renders the family icon (`icon-180.png`) and the name `mikogym` instead of the openGym mark and "openGym" (login head and anywhere else it is used). Gated by `isMikogym()`. | `e4a68a94`, `BrandLogo.jsx:3` (import), `:21` (`BrandLogo`) |
| P3b | `frontend/scripts/mikogym-brand.mjs` | `frontend/index.html` itself is not edited; this plugin (added file, P0) rewrites it at build. At build: `<title>`, `apple-mobile-web-app-title`, description, `theme-color #0c0e12`, the two boot-error strings and the boot-screen mark are rewritten; `closeBundle` writes `manifest.json` (name and short_name `mikogym`) and copies `brand/mikogym-icon-180.png` and `-512.png` over `icon-180.png` and `icon-512.png`. Service worker cache names stay `opengym-*` (D8 option a). `configResolved` throws when `VITE_SOURCE_URL` is empty, so a mikogym build never ships without the AGPL source offer (RNF-010); `build-spa` always sets it. | `e4a68a94`, `index.html:51-71`, `public/manifest.json`, `public/icon-180.png`, `public/icon-512.png` |
| P4 | `frontend/src/views/Settings.jsx` | Footer source link (RF-008, CA-056, RNF-010, PD-05): in the mikogym build the "Source code" href and the NOTICE.md link (`<src>/blob/main/NOTICE.md`) use `VITE_SOURCE_URL` (set by `scripts/build-spa.mjs`, default `https://github.com/indoor-solutions/mikogym`, owner to confirm PD-05); unset, no link rather than upstream's. The Gym visual attribution text and link are unchanged word for word. | `e4a68a94`, `Settings.jsx:184` (`src`), `:1351` (Source code), `:1355` (NOTICE.md) |
| P7a | `frontend/src/views/settings-pages.js` | `pageVisible('zepp')` is false in the mikogym build: watch apps are out of v1 (SRS RF-007) and the server has no `/api/watch/*` (404). Gated by `isMikogym()`; `ZeppSettings.test.jsx` and `settings-pages.test.jsx` untouched and green (flag unset). | `e4a68a94`, `settings-pages.js:108` (`zepp`) |
| P7b | `frontend/src/views/Modules.jsx` | Settings → Modules does not probe `/api/watch/links` (`relayLinks()`) in the mikogym build, same reason as the Zepp page. Gated by `isMikogym()`; imports it at `:14`. | `e4a68a94`, `Modules.jsx:40` |
| P8a | `frontend/src/App.jsx` | The boot `syncPushSubscription()` re-sync is skipped in the mikogym build: no `/api/push/*` on the server (push is out of v1). Gated by `isMikogym()` (import at `:36`). | `e4a68a94`, `App.jsx:274` |
| P8b | `frontend/src/store/useUI.js` | `pushRestTimer` and `cancelPushRestTimer` send nothing in the mikogym build (`/api/push/rest-timer`, `/api/push/rest-timer/cancel` do not exist). Gated by `isMikogym()` (import at `:17`). The on-screen rest timer is unchanged. | `e4a68a94`, `useUI.js:48`, `:52` |
| P8c | `frontend/src/views/Workout.jsx` | The live-presence heartbeat effect (and with it the "left" signals) does not start in the mikogym build: no `/api/activity` on the server. Gated by `isMikogym()` (import at `:97`). | `e4a68a94`, `Workout.jsx:2663` (effect guard) |
| P9 | `frontend/src/App.jsx` | The boot `startWatchRelay()` is skipped in the mikogym build: it polled `GET /api/watch/events` (404, no `/api/watch/*` on the server). Gated by `isMikogym()`. `bindWatchAppActions` and `startWatchSync` make no network calls (local handlers, phone app only) and are left as they are. | `e4a68a94`, `App.jsx:525` |

## Added files

| File | Reason |
|---|---|
| `frontend/src/mikogym/flag.js` | `isMikogym()`, the call-time patch flag (T3.1). |
| `frontend/src/mikogym/flag.test.js` | Tests SCF-050: the flag. |
| `frontend/src/mikogym/with-flag.js` | Test helper: stub the flag, reset modules, import fresh. |
| `frontend/scripts/mikogym-brand.mjs` | The gated `mikogymBrand` Vite plugin (P0). |
| `frontend/src/mikogym/brand-plugin.test.js` | Tests SCF-050: plugin gate and the `sw-lazy.test.js` greps. |
| `frontend/src/mikogym/login.test.jsx` | Tests CA-052: the mikogym sign-in screen (P1). |
| `frontend/src/mikogym/settings-rows.test.jsx` | Tests CA-050 and RF-008 P5: hidden Settings rows and no push switch (P2, P5, P6). |
| `frontend/src/mikogym/brand-logo.test.jsx` | Tests CA-054: `BrandLogo` in both builds (P3). |
| `frontend/src/mikogym/footer.test.jsx` | Tests CA-056: the About footer in both builds (P4). |
| `frontend/src/mikogym/absent-endpoints.test.jsx` | Tests CA-050: no `/api/push/*` (boot sync, rest timer) and no `/api/activity` calls in the mikogym build, upstream unchanged flag unset (P8a, P8b, P8c); also no `/api/watch/*` relay at boot (P9). |
| `frontend/src/mikogym/source-offer.test.js` | Tests RNF-010: the brand plugin refuses a build without `VITE_SOURCE_URL` (P3b). |
| `frontend/src/mikogym/zepp.test.jsx` | Tests CA-050: no Zepp page and no `/api/watch/links` probe in the mikogym build, upstream unchanged flag unset (P7a, P7b). |
| `frontend/src/mikogym/advent-search.test.js` | Tests V-002: the Advent calendar search entry exists and is offered only in December. |
