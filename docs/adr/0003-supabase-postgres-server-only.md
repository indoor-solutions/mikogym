# Supabase Postgres, server-only access through postgres.js

Status: accepted (2026-11-26)

Data lives in Supabase Postgres. Migrations are SQL files in `supabase/migrations/`, applied locally with the Supabase CLI. The browser never talks to the database: every table has row level security enabled with no policies (deny-all) and only the Next.js server reaches it through `postgres` (postgres.js) over `DATABASE_URL`, using the transaction pooler with `prepare: false` on Vercel. Same pattern as mikotareas ADR 0004 and 0011. Tables: `profiles` (id 16-char, name, Google subject, created), `profile_state` (state jsonb, rev), `app_sessions` (token hash, profile id, provider_auth_at, expires, revoked).

## Considered Options

- supabase-js with the service key: rejected. No multi-statement transactions, which the atomic state write needs (ADR 0005).
- A file or KV store like upstream: rejected. Serverless instances share nothing.

## Consequences

- `state` is stored whole in one jsonb row; upstream's own bookkeeping keys (`_rev`, `_wid`, `_wids`, `_unstamped`, `_prior`) live inside it.
- Isolation is application-enforced: every query filters by the session's profile id, with an integration test using two profiles.

## Amendment 2026-11-26 (SRS 0.2)

- `profile_state.state` is stored as text (exact JSON written); `rev` and `wid` are plain columns written in the same UPDATE.
