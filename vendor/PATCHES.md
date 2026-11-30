# Vendor patches

Every deviation of `vendor/opengym/**` from upstream `e4a68a94` is a numbered row here (ADR 0002).

## Gating rule (D7)

Every patch is gated behind the build flag `VITE_MIKOGYM=1`, so the upstream test suite runs unchanged: zero upstream test edits. An upstream test that a patch would invalidate is listed here and sent to the owner. It is never edited silently (immutable-tests rule).

## Patches

| Id | File | Reason | Upstream ref |
|---|---|---|---|
| V-001 | `frontend/src/store/useStore.stale-sync.test.jsx` | Test-only fix, approved by the owner on 2026-11-27 (exception to the zero-upstream-test-edits rule). The test "a revision check for A answered under B starts no pull and confirms nothing" compared two `Date.now()` reads that can fall in the same millisecond (`expected 1795789114473 not to be 1795789114473`), so it failed at random, also on a clean upstream clone. The patch keeps `Date.now()` strictly after the captured `synced` while B signs in; assertions unchanged. Not gated by `VITE_MIKOGYM` (test file, no runtime effect). | `e4a68a94`, line 207-210 |
| P0 | `frontend/vite.config.js` | Registers the gated `mikogymBrand` Vite plugin (`...mikogymBrand(process.env)` in `plugins`, plus its import). Contributes nothing unless `VITE_MIKOGYM=1`, so an upstream build is unchanged. Keeps the two lines `sw-lazy.test.js:77-79` greps for. | `e4a68a94`, `vite.config.js:8` (imports), `:110` (`plugins`) |
| P1 | `frontend/src/views/Login.jsx` | Google-only sign-in (RF-008, CA-052). Gated by `isMikogym()`: the sign-in screen is always the single-provider screen (`ssoOnly`), labelled from `config.oidc.label` with a `Google` fallback so it holds even before `/api/config` answers; no guest entrance; the break-glass "Admin? Use your passkey" block is not rendered. `Login.oidc.test.jsx` is untouched and still green (flag unset). | `e4a68a94`, `Login.jsx:15` (import), `:73` (`canGuest`), `:78-80` (`sso`, `ssoOnly`, `label`), `:130` (break-glass) |
| P2 | `frontend/src/views/Settings.jsx` | Hides the Account rows without an endpoint behind them (RF-007, CA-050): Passkeys, Sign in with provider (`OidcRow`), Add another device (`DeviceLinkRow`). Gated by `isMikogym()`. `Sign out` and `Sign out everywhere` stay. `Settings.passkeys.test.jsx` and `OidcAccount.test.jsx` are untouched and green (flag unset). | `e4a68a94`, `Settings.jsx:1` (import `isMikogym`), `:1397-1399` |
| P6 | `frontend/src/views/Settings.jsx` | Hides the "Pair the mobile app" row (no `/api/pair/*`, RF-007). Same gate and block as P2. | `e4a68a94`, `Settings.jsx:1400-1401` |
| P5 | `frontend/src/views/Settings.jsx` | `NotificationsCard` renders nothing, so the push switch and `enablePush` are not reachable (push is out of v1, RF-008; contract section 3). | `e4a68a94`, `Settings.jsx:1688-1689` |
| P5 | `frontend/src/views/settings-pages.js` | `pageVisible('reminders')` is false on the web build, so the Reminders row, the `/settings/reminders` route (redirects to `/settings`) and its search hits are gone. Imports `isMikogym` at `:12`. | `e4a68a94`, `settings-pages.js:12` (import), `:87` (`reminders`) |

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
