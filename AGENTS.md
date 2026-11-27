# mikogym: agent instructions

Family-only (max 4 people) web fork of openGym behind a Next 16 backend on Vercel Hobby + Supabase free. Spec: `docs/srs/SRS.md`. Glossary: `CONTEXT.md`. Decisions: `docs/adr/`. Plan: `docs/plans/mikogym-v1-plan.md`.

## Rules

- Strict TDD: failing test first; CA ids in test names (`CA-xxx`), scaffold tests use `SCF-xxx`.
- Immutable tests: never delete, skip, comment out or weaken a failing test. This includes the vendored upstream tests: a patch that invalidates one is listed in `vendor/PATCHES.md` and sent to the owner.
- Code, comments and docs in English; `docs/srs/SRS.md` in Spanish; new UI copy owned by `apps/web` in Spanish.
- `packages/domain` is pure TypeScript: no Next, React, `postgres` or `server-only` imports, no `Math.random` or `Date.now` (lint-enforced).
- Every mutation fails closed: check preconditions at the door, keep the atomic claim in the transaction, 409 and zero mutation on a late conflict, prove it with a "row identical after failure" test.
- Every profile-scoped query filters by `profile_id`; add a cross-profile integration test.
- Google is behind the `IdentityProvider` port with a fake adapter; tests never call real services. Integration tests hit real local Supabase and fail loudly when env is missing (never skipped).
- `vendor/opengym/**` differs from upstream only through numbered patches in `vendor/PATCHES.md`, gated behind `VITE_MIKOGYM=1`.
- `brand/` is all rights reserved (ADR 0009); everything else is AGPL-3.0.
- Never commit secrets; `.env.example` holds names only.
- Resource safety: iterate with affected tests only (`vitest related`), full suites only at close.

## Delivery

autonomy-ceiling: pr
