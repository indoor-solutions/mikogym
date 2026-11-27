-- Walking skeleton schema (CU-001). ADR 0003 / RNF-005: deny-all for the browser roles; only the server
-- (postgres role, over DATABASE_URL) reaches data. ADR 0004: app-owned sessions and single-use OIDC flows.

-- Future objects in public never get grants for the browser roles.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public;

create table public.profiles (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{16}$'),
  name text not null,
  name_key text not null unique, -- case/accent-folded name: the atomic claim for CA-024
  google_sub text not null unique, -- the Google subject identifies a profile; the e-mail only admits
  auth_user_id uuid unique null, -- Supabase Auth user, removed on account delete
  created_at timestamptz not null default now()
);

-- One row per profile. `state` is the exact JSON text as written (upstream server.js:564-566), so key order and
-- bytes survive and \u0000 inside a JSON string is storable (jsonb would reorder keys and reject it).
-- `rev` and `wid` are plain columns written in the SAME UPDATE as `state`, from the committed _rev and _wid, so the
-- 30-second poll (`GET /api/data/rev`) never reads the multi-megabyte text.
create table public.profile_state (
  profile_id text primary key references public.profiles (id) on delete cascade,
  state text not null,
  rev int not null default 0,
  wid text null,
  updated_at timestamptz not null default now()
);

-- Only the SHA-256 of the session token is stored (RNF-006). `admitted_email` is the verified Google e-mail the
-- session was admitted under (D10): it is re-checked against ALLOWED_EMAILS on every request.
create table public.app_sessions (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  profile_id text not null references public.profiles (id) on delete cascade,
  admitted_email text not null,
  provider_auth_at timestamptz not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz null
);
create index app_sessions_profile_id_idx on public.app_sessions (profile_id);

-- Single-use OIDC flows: claimed atomically at the callback. `client_hash` is the SHA-256 of the normalized client
-- address, for the per-address throttle.
create table public.oidc_flows (
  state_hash bytea primary key,
  binding_hash bytea not null,
  client_hash bytea not null,
  mode text not null check (mode in ('web', 'reauth')),
  profile_id text null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz null
);
create index oidc_flows_client_created_idx on public.oidc_flows (client_hash, created_at);
create index oidc_flows_expires_idx on public.oidc_flows (expires_at);

-- Target of the daily keep-alive touch and of the backup-age check (D5, T5.4).
create table public.keepalive (
  id int primary key default 1 check (id = 1),
  touched_at timestamptz not null default now(),
  last_backup_at timestamptz null
);
insert into public.keepalive (id) values (1);

alter table public.profiles enable row level security;
alter table public.profile_state enable row level security;
alter table public.app_sessions enable row level security;
alter table public.oidc_flows enable row level security;
alter table public.keepalive enable row level security;

revoke all on all tables in schema public from anon, authenticated;
