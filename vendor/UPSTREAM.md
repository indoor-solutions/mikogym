# Upstream: openGym

| Field | Value |
|---|---|
| Repository | https://github.com/DuarteSantos8/openGym |
| Pinned commit | `e4a68a94c42a3c17cbd560d66ce2e46a7048ab99` (2026-11-15) |
| Licence | AGPL-3.0 (`LICENSE`, `NOTICE.md`) |
| Update policy | Manual re-vendoring (ADR 0002); re-apply `PATCHES.md`, re-run the SPA suite |

## Included (copied with `git archive` at the pinned commit, upstream-relative layout kept, ADR 0001 / D6)

`frontend/` (whole, including `android/ ios/ garmin/ resources/` as inert fixtures read by upstream tests), `api/` (whole; read by tests and `sync-stamps.js`, never deployed), `catalogue/i18n`, `catalogue/browse`, `scripts/`, `web/` (nginx.conf.template, Dockerfile, 05-check-base-path.sh; read by upstream tests), `docs/GARMIN.md` (read by a contract test), `website/.well-known`, `mcp/src`, `.github/workflows/ios.yml` (inert at this depth), `LICENSE`, `NOTICE.md`.

## Excluded

`catalogue/media` (goes to Storage, P4), `catalogue/exercises`, `helm/`, `kubernetes/`, `cloudflare/`, `fastlane/`, `watch-zepp/`, the rest of `website/`, and everything else at the upstream root.

## Integrity

`vendor/upstream-manifest.json` holds the sha256 of every vendored file. `node scripts/verify-vendor.mjs` fails on any file that differs and is not in `PATCHES.md`, and on any added file not in the "Added files" table.

## Baseline (clean clone vs vendored copy)

## Baseline numbers (2026-11-26, `vitest run --maxWorkers=50%` inside `frontend/`, Vitest 4, Node 24)

| Run | Files | Tests | Passed | Failed |
|---|---|---|---|---|
| Clean clone @ e4a68a94 | 898 | 10101 | 10100 | 1 (`useStore.stale-sync.test.jsx`, timing flake) |
| Vendored copy | 898 | 10101 | 10101 | 0 |

Same 898 files and 10101 test ids in both runs. The single clone failure passed in both vendored runs: a flake, not a vendoring difference. `npm run check:native-localizations` passes in the vendored copy.

First vendored run failed 12 tests in 3 files because upstream tests read `web/Dockerfile`, `web/05-check-base-path.sh` and `docs/GARMIN.md`; those files were added to the vendored set (tests unchanged).
