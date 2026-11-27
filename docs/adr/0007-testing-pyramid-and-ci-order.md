# Testing pyramid and CI order

Status: accepted (2026-11-26)

Same as mikotareas ADR 0008. Many fast unit tests (Vitest, Node) for `packages/domain` and web modules; integration tests against a real local Postgres (Supabase CLI) that fail loudly when `DATABASE_URL` is missing and are never skipped; a few Playwright end-to-end tests using the WebKit `iPhone 15` preset. GitHub Actions runs in fixed order: typecheck, lint, unit, integration, e2e. The upstream frontend suite (Vitest 4 + happy-dom, 898 files) runs as its own CI job in the vendored package. Strict TDD: the failing test comes first, acceptance-criteria ids (`CA-xxx`) appear in test names, scaffold tests use `SCF-xxx`. Failing tests are never deleted, skipped or weakened.

## Considered Options

- Chromium mobile emulation only: rejected as default; the target is iPhone Safari.
