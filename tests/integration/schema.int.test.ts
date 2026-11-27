import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connect,
  publicTables,
  seedEveryTable,
  truncateAll,
  type Seed,
  type Sql,
} from "./support/db";

const sql = connect();
let seed: Seed;
let tables: string[];

beforeAll(async () => {
  await truncateAll(sql);
  seed = await seedEveryTable(sql);
  tables = await publicTables(sql);
});

afterAll(async () => {
  await truncateAll(sql);
  await sql.end();
});

type Column = { column_name: string; data_type: string; is_nullable: string; is_generated: string };

async function columns(table: string): Promise<Record<string, Column>> {
  const rows = await sql<Column[]>`
    select column_name, data_type, is_nullable, is_generated
    from information_schema.columns where table_schema = 'public' and table_name = ${table}
  `;
  return Object.fromEntries(rows.map((r) => [r.column_name, r]));
}

/** Runs `fn` inside a transaction under the given SQL role; the transaction is rolled back. */
async function asRole<T>(role: "anon" | "authenticated", fn: (tx: Sql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    return fn(tx as unknown as Sql);
  }) as Promise<T>;
}

describe("RNF-005 database lockdown", () => {
  it("RNF-005 the schema holds exactly the planned tables", () => {
    expect(tables).toEqual([
      "app_sessions",
      "keepalive",
      "oidc_flows",
      "profile_state",
      "profiles",
    ]);
  });

  it("RNF-005 every public table has RLS enabled and zero policies", async () => {
    for (const table of tables) {
      const [rls] = await sql<{ relrowsecurity: boolean }[]>`
        select relrowsecurity from pg_class
        where oid = ${`public.${table}`}::regclass
      `;
      expect(rls?.relrowsecurity, `${table} RLS`).toBe(true);
      const [policies] = await sql<{ n: number }[]>`
        select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = ${table}
      `;
      expect(policies?.n, `${table} policies`).toBe(0);
    }
  });

  it("RNF-005 anon and authenticated roles can neither select nor write any table", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      for (const table of tables) {
        await expect(
          asRole(role, (tx) => tx.unsafe(`select * from public."${table}" limit 1`)),
          `${role} select ${table}`,
        ).rejects.toMatchObject({ code: "42501" });
        await expect(
          asRole(role, (tx) => tx.unsafe(`delete from public."${table}"`)),
          `${role} delete ${table}`,
        ).rejects.toMatchObject({ code: "42501" });
        await expect(
          asRole(role, (tx) => tx.unsafe(`insert into public."${table}" default values`)),
          `${role} insert ${table}`,
        ).rejects.toMatchObject({ code: "42501" });
      }
    }
  });
});

describe("RNF-006 session secrecy schema", () => {
  it("RNF-006 app_sessions has no column that can hold a raw token (token_hash bytea, 32 bytes)", async () => {
    const cols = await columns("app_sessions");
    expect(cols["token_hash"]?.data_type).toBe("bytea");
    expect(Object.keys(cols).filter((name) => /token/.test(name))).toEqual(["token_hash"]);
    expect(
      Object.values(cols)
        .filter((c) => c.data_type === "text")
        .map((c) => c.column_name)
        .sort(),
    ).toEqual(["admitted_email", "profile_id"]);
    await expect(
      sql`insert into public.app_sessions (token_hash, profile_id, admitted_email, provider_auth_at, expires_at)
          values (${Buffer.alloc(31)}, ${seed.profileId}, 'a@e2e.test', now(), now() + interval '1 day')`,
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("RNF-006 app_sessions.admitted_email is text not null", async () => {
    const cols = await columns("app_sessions");
    expect(cols["admitted_email"]).toMatchObject({ data_type: "text", is_nullable: "NO" });
  });
});

describe("RF-005 schema", () => {
  it("CA-041 profile_state.state is text and rev is an int column (no generated column, no jsonb)", async () => {
    const cols = await columns("profile_state");
    expect(cols["state"]).toMatchObject({
      data_type: "text",
      is_nullable: "NO",
      is_generated: "NEVER",
    });
    expect(cols["rev"]).toMatchObject({
      data_type: "integer",
      is_nullable: "NO",
      is_generated: "NEVER",
    });
    expect(Object.values(cols).some((c) => c.data_type === "jsonb" || c.data_type === "json")).toBe(
      false,
    );
  });

  it("CA-041 rev and wid are plain columns written in the same UPDATE as state (repository-level equality with the stored _rev/_wid is asserted in T1.8)", async () => {
    // \u0000 inside a JSON string survives a text column (jsonb would reject it) and key order is preserved.
    const state = '{"z":1,"a":"\\u0000","_rev":7,"_wid":"abcdef0123456789"}';
    await sql`update public.profile_state set state = ${state}, rev = ${7}, wid = ${"abcdef0123456789"}
              where profile_id = ${seed.profileId}`;
    const [row] = await sql<{ state: string; rev: number; wid: string | null }[]>`
      select state, rev, wid from public.profile_state where profile_id = ${seed.profileId}
    `;
    expect(row).toEqual({ state, rev: 7, wid: "abcdef0123456789" });
  });

  it("CA-041 profile_state.wid is a text null column", async () => {
    const cols = await columns("profile_state");
    expect(cols["wid"]).toMatchObject({
      data_type: "text",
      is_nullable: "YES",
      is_generated: "NEVER",
    });
    await sql`update public.profile_state set wid = null where profile_id = ${seed.profileId}`;
    const [row] = await sql<{ wid: string | null }[]>`
      select wid from public.profile_state where profile_id = ${seed.profileId}
    `;
    expect(row?.wid).toBeNull();
  });

  it("RF-005 keepalive has exactly one seeded row (id=1) with RLS enabled and zero policies", async () => {
    const rows = await sql<{ id: number; last_backup_at: Date | null }[]>`
      select id, last_backup_at from public.keepalive
    `;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(1);
    expect(rows[0]?.last_backup_at).toBeNull();
    await expect(sql`insert into public.keepalive (id) values (2)`).rejects.toMatchObject({
      code: "23514",
    });
    const [rls] = await sql<{ relrowsecurity: boolean }[]>`
      select relrowsecurity from pg_class where oid = 'public.keepalive'::regclass
    `;
    expect(rls?.relrowsecurity).toBe(true);
  });
});
