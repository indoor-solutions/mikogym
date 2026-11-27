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
