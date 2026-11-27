export type IntegrationEnv = { databaseUrl: string };

type Source = Record<string, string | undefined>;

/** The local Supavisor pooler port (supabase/config.toml [db.pooler], transaction mode). */
export const POOLER_PORT = "55629";

function read(source: Source, name: string): string {
  const value = source[name];
  if (value === undefined || value === "") {
    throw new Error(
      `${name} is required to run integration tests (ADR 0007): run \`pnpm db:start\` and export the Supabase env`,
    );
  }
  if (/^["']/.test(value)) {
    throw new Error(
      `${name} begins with a quote: strip the quotes from \`supabase status -o env\` output`,
    );
  }
  return value;
}

export function parseIntegrationEnv(source: Source): IntegrationEnv {
  const databaseUrl = read(source, "DATABASE_URL");
  try {
    new URL(databaseUrl);
  } catch {
    throw new Error(`DATABASE_URL is not a parseable URL: ${databaseUrl}`);
  }
  return { databaseUrl };
}

/**
 * Connection string through the local Supavisor pooler. The local pooler needs a tenant in the user name, so the
 * URL is `postgresql://postgres.pooler-dev:<db password>@127.0.0.1:55629/postgres` (plain `postgres` is refused with
 * ENOIDENTIFIER). Throws naming DATABASE_URL_POOLED when it is missing
 * (never falls back to DATABASE_URL, never skips) and when it does not target the pooler port.
 */
export function pooledDatabaseUrl(source: Source = process.env): string {
  const url = read(source, "DATABASE_URL_POOLED");
  let port: string;
  try {
    port = new URL(url).port;
  } catch {
    throw new Error(`DATABASE_URL_POOLED is not a parseable URL: ${url}`);
  }
  if (port !== POOLER_PORT) {
    throw new Error(
      `DATABASE_URL_POOLED must target the Supavisor pooler on port ${POOLER_PORT} (got port ${port || "default"})`,
    );
  }
  return url;
}
