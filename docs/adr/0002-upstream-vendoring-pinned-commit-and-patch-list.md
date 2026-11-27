# Upstream vendoring: pinned commit e4a68a94 with a numbered patch list

Status: accepted (2026-11-26)

openGym is copied into the repository at commit `e4a68a94c42a3c17cbd560d66ce2e46a7048ab99` (no submodule, no fork-sync). Every deviation from upstream is a numbered patch in `vendor/PATCHES.md`, each with the reason and the upstream file:line it touches. Initial list: P1 Login shows only "Continuar con Google" (hide the passkey break-glass at `views/Login.jsx:121-135`); P2 hide the Settings rows whose endpoints do not exist: Passkeys, Sign in with provider, device link, pair app (`views/Settings.jsx:1397-1402`); P3 rebrand touchpoints (`index.html`, `public/manifest.json`, `public/sw.js` cache names, `BrandLogo.jsx`, user-visible locale strings, never a blind replace: ~11,000 occurrences); P4 source link points to the mikogym repository, Gym visual attribution kept (`Settings.jsx:1351-1355`); P5 push reminders row hidden if the push endpoints stay absent. Upstream `api/coach/core/*` is kept because the SPA imports it at build time. Upstream frontend tests (Vitest 4 + happy-dom, 898 files) keep running in CI; a patch that breaks one must update it with the reason recorded in `PATCHES.md`. Upstream updates are manual re-vendoring: re-apply the patches, re-run `docs/research/opengym-api-contract.md` verification.

## Considered Options

- Track upstream with git subtree/merge: rejected. Few commits per year matter to a four-person family app; merge noise and breakage of the server contract outweigh the benefit.
- Rebuild from the compiled app: rejected. AGPL requires the source and the tests are the safety net.

## Consequences

- Patches are the only place where the vendored tree may differ; the immutable-tests rule applies to vendored tests too.

## Amendment 2026-11-26 (SRS 0.2)

- D7: every patch is gated behind `VITE_MIKOGYM=1` so upstream tests run unchanged. D8/D9: the integrity manifest (`vendor/upstream-manifest.json`) and the upstream suite as its own CI job.
