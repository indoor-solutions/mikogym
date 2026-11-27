import { randomBytes } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { parseIntegrationEnv, pooledDatabaseUrl } from "./env";

export type { Sql };

export function integrationEnv() {
  return parseIntegrationEnv(process.env);
}

export const INTEGRATION_APPLICATION_NAME = "mikogym-it";

/** Connection as the `postgres` role (owner; bypasses RLS). Callers end it in afterAll. */
export function connect(): Sql {
  return postgres(integrationEnv().databaseUrl, {
    onnotice: () => {},
    // Lets cleanup hooks terminate only the backends of the integration suite.
    connection: { application_name: INTEGRATION_APPLICATION_NAME },
  });
}

/** Connection through the local Supavisor pooler (transaction mode, no prepared statements). `@pooled` tests only. */
export function connectPooled(): Sql {
  return postgres(pooledDatabaseUrl(), {
    onnotice: () => {},
    prepare: false,
    connection: { application_name: INTEGRATION_APPLICATION_NAME },
  });
}

export async function publicTables(sql: Sql): Promise<string[]> {
  const rows = await sql<{ tablename: string }[]>`
    select tablename from pg_tables where schemaname = 'public' order by tablename
  `;
  return rows.map((row) => row.tablename);
}

/** Empties every table in schema public except `keepalive`, whose single seeded row is part of the schema. */
export async function truncateAll(sql: Sql): Promise<void> {
  const tables = (await publicTables(sql)).filter((table) => table !== "keepalive");
  if (tables.length === 0) return;
  const list = tables.map((table) => `public."${table}"`).join(", ");
  await sql.unsafe(`truncate table ${list} restart identity cascade`);
  await sql`update public.keepalive set touched_at = now(), last_backup_at = null where id = 1`;
}

export type Seed = {
  profileId: string;
  sessionTokenHash: Buffer;
  flowStateHash: Buffer;
  email: string;
};

/** Seeds one row in every table of the current schema, as `postgres`. */
export async function seedEveryTable(sql: Sql): Promise<Seed> {
  const profileId = randomBytes(12).toString("base64url"); // 16 url-safe characters
  const email = `seed-${profileId.toLowerCase()}@e2e.test`;
  const sessionTokenHash = randomBytes(32);
  const flowStateHash = randomBytes(32);
  await sql`
    insert into public.profiles (id, name, name_key, google_sub)
    values (${profileId}, 'Seed', ${`seed-${profileId}`}, ${`sub-${profileId}`})
  `;
  await sql`insert into public.profile_state (profile_id, state) values (${profileId}, '{}')`;
  await sql`
    insert into public.app_sessions (token_hash, profile_id, admitted_email, provider_auth_at, expires_at)
    values (${sessionTokenHash}, ${profileId}, ${email}, now(), now() + interval '1 day')
  `;
  await sql`
    insert into public.oidc_flows (state_hash, binding_hash, client_hash, mode, expires_at)
    values (${flowStateHash}, ${randomBytes(32)}, ${randomBytes(32)}, 'web', now() + interval '10 minutes')
  `;
  return { profileId, sessionTokenHash, flowStateHash, email };
}
