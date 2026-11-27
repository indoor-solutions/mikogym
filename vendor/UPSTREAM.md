# Upstream: openGym

| Field | Value |
|---|---|
| Repository | https://github.com/DuarteSantos8/openGym |
| Pinned commit | `e4a68a94c42a3c17cbd560d66ce2e46a7048ab99` (2026-11-15) |
| Licence | AGPL-3.0 (`LICENSE`, `NOTICE.md`) |
| Update policy | Manual re-vendoring (ADR 0002); re-apply `PATCHES.md`, re-run the SPA suite |

## Included (copied with `git archive` at the pinned commit, upstream-relative layout kept, ADR 0001 / D6)

`frontend/` (whole, including `android/ ios/ garmin/ resources/` as inert fixtures read by upstream tests), `api/` (whole; read by tests and `sync-stamps.js`, never deployed), `catalogue/i18n`, `catalogue/browse`, `scripts/`, `web/nginx.conf.template`, `website/.well-known`, `mcp/src`, `.github/workflows/ios.yml` (inert at this depth), `LICENSE`, `NOTICE.md`.

## Excluded

`catalogue/media` (goes to Storage, P4), `catalogue/exercises`, `helm/`, `kubernetes/`, `cloudflare/`, `fastlane/`, `watch-zepp/`, the rest of `website/`, and everything else at the upstream root.

## Integrity

`vendor/upstream-manifest.json` holds the sha256 of every vendored file. `node scripts/verify-vendor.mjs` fails on any file that differs and is not in `PATCHES.md`, and on any added file not in the "Added files" table.

## Baseline (clean clone vs vendored copy)

See the "Baseline numbers" section below, filled by the T0.2 baseline run.
