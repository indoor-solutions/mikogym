# pnpm workspaces monorepo: apps/web, packages/domain and the vendored openGym SPA

Status: accepted (2026-11-26)

The repository is a pnpm workspaces monorepo: `apps/web` (Next.js 16 App Router, React 19: API routes, session, sync, media rewrite), `packages/domain` (pure TypeScript: session, naming, sync-contract rules; no framework or database imports, lint-enforced as in mikotareas ADR 0002) and the vendored openGym frontend (ADR 0002), built with Vite as a client-only SPA (`base: './'`, `HashRouter`) and served by Next through a catch-all route. Non-file paths are redirected to `/` because the SPA derives its API base from `location.pathname` (see `docs/research/opengym-api-contract.md` section 5). The product is web/PWA only: Capacitor iOS/Android, Garmin, Zepp and watch apps are removed from the vendored tree.

## Considered Options

- Rewrite the UI in Next components: rejected. The openGym UX is the product (SRS OBJ-004) and ~898 upstream test files protect it.
- Run upstream `api/server.js` as is: rejected. It is a single-process Node server with file storage (`atomicWrite`, server.js:240), which does not fit Vercel functions or Postgres.
- Turborepo: rejected, same reasoning as mikotareas ADR 0002.

## Consequences

- The SPA build is a prebuild step whose output is served as static assets; `apps/web` never imports SPA code at runtime.
- Upstream `api/coach/core/*` stays in the tree because the SPA imports it at build time (ADR 0002).

## Amendment 2026-11-26 (SRS 0.2)

- D6: native directories are kept; the web app serves the SPA build from `apps/web/public`.
