# Exercise media: unmodified files in Supabase Storage, served under /exercise-media/*

Status: accepted (2026-11-26)

The 13,108 exercise files (6,554 `still/*.webp` + 6,554 `clip/*.mp4`, at most 180 px, 215 MB) are uploaded unmodified to a Supabase Storage bucket and served at `/exercise-media/*` through a Next rewrite, so the SPA's relative URLs (`frontend/src/lib/exercises.js:194-195`) work unchanged. Licence basis: root `NOTICE.md:61` lets a non-commercial fork keep the unmodified 180 px media together with the notice. The "Gym visual" attribution and NOTICE link stay in Settings (`Settings.jsx:1352-1355`), `NOTICE.md` ships in the repository, and the media is never used for AI features, resized or reused outside the app (NOTICE.md lines 59-64).

## Considered Options

- Commit the media to git or the Vercel build: rejected. 215 MB and 13,108 files bloat the repo and the deployment.
- Vercel Blob: rejected, a second storage vendor for no gain.

## Consequences

- NOTICE.md forbids hotlinking and a public CDN. Resolved (SRS PD-03, 2026-11-26): the bucket is private; `/exercise-media/*` checks the app session and answers 302 to a short-lived signed URL, so no public or hotlinkable URL exists.
- Free-tier Storage size and egress limits are not verified (SRS PD-04).

## Amendment 2026-11-26 (SRS 0.2)

- D4: `/exercise-media/*` is a same-origin proxy that checks the app session and streams from private Storage with `Range` support; no signed URL, no CDN.
