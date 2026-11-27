import postgres from "postgres";
import { truncateAll } from "../../integration/support/db";

const url = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55622/postgres";

/** Empties every table so each e2e test starts from "nobody has ever signed in". */
export async function resetDatabase(): Promise<void> {
  const sql = postgres(url, { max: 1, prepare: false });
  try {
    await truncateAll(sql);
  } finally {
    await sql.end();
  }
}

/** Ages every session's provider sign-in stamp past the 5-minute reauth window (RF-006). */
export async function ageProviderAuth(): Promise<void> {
  const sql = postgres(url, { max: 1, prepare: false });
  try {
    await sql`update public.app_sessions set provider_auth_at = now() - interval '1 hour'`;
  } finally {
    await sql.end();
  }
}
