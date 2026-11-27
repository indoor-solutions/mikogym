import { createServer } from "node:net";
import postgres, { type Sql as PgSql } from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makeFakeIdentityProvider } from "@/modules/auth/adapters/fake-identity";
import { makePostgresProfileDirectory } from "@/modules/auth/adapters/postgres-profile-directory";
import { makeSupabaseGoogleIdentity } from "@/modules/auth/adapters/supabase-google-identity";
import type { IdentityProvider } from "@/modules/auth/ports";
import { makePostgresAccountRepository } from "@/modules/account/adapters/postgres-account-repository";
import { makeDeleteAccountHandler } from "@/modules/account/http/delete";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const ORIGIN = "http://127.0.0.1:3003";
const allowList = parseAllowList("ana@x.test,beto@x.test");
const store = makePostgresSessionStore(sql);
const profiles = makePostgresProfileDirectory(sql);

afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

const session = (request: Request) =>
  resolveSession({ store, origin: ORIGIN, allowList }, request.headers.get("cookie"));

type Who = { id: string; name: string; token: string; authUserId: string };

/** A profile with a state row, one live session and an auth user; `reauthAgoMs` ages the provider sign-in stamp. */
async function member(name: string, email: string, reauthAgoMs = 0): Promise<Who> {
  const id = newProfileId();
  const authUserId = crypto.randomUUID();
  await sql`
    insert into public.profiles (id, name, name_key, google_sub, auth_user_id)
    values (${id}, ${name}, ${name.toLowerCase()}, ${`sub-${id}`}, ${authUserId})`;
  await sql`insert into public.profile_state (profile_id, state, rev) values (${id}, ${`{"owner":"${name}"}`}, 3)`;
  const token = generateToken();
  await store.create({
    tokenHash: hashToken(token),
    profileId: id,
    admittedEmail: email,
    providerAuthAt: new Date(Date.now() - reauthAgoMs),
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  return { id, name, token, authUserId };
}

const snapshot = async () => ({
  profiles: await sql`select * from public.profiles order by id`,
  state: await sql`select * from public.profile_state order by profile_id`,
  sessions: await sql`select * from public.app_sessions order by token_hash`,
  flows: await sql`select * from public.oidc_flows order by state_hash`,
});

function handlerWith(
  options: {
    identity?: Pick<IdentityProvider, "discard">;
    sql?: PgSql;
    session?: typeof session;
  } = {},
) {
  return makeDeleteAccountHandler({
    session: options.session ?? session,
    profiles,
    repo: makePostgresAccountRepository(options.sql ?? sql),
    identity: options.identity ?? makeFakeIdentityProvider(),
    origin: ORIGIN,
    now: () => new Date(),
  });
}

const call = (
  handler: ReturnType<typeof handlerWith>,
  who: { token?: string },
  body: unknown,
  headers: Record<string, string> = {},
) =>
  handler(
    new Request(`${ORIGIN}/api/account/delete`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(who.token ? { cookie: `gymsid=${who.token}` } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );

const MIN = 60_000;
const count = async (table: string, profileId: string, column = "profile_id") =>
  (
    await sql.unsafe<{ n: number }[]>(
      `select count(*)::int as n from public.${table} where ${column} = $1`,
      [profileId],
    )
  )[0]!.n;

describe("RF-006 POST /api/account/delete", () => {
  it("RF-006 answers 401 without a session", async () => {
    await member("Ana", "ana@x.test");
    const before = await snapshot();
    const response = await call(handlerWith(), {}, { name: "Ana", provider: true });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "not signed in" });
    expect(await snapshot()).toEqual(before);
  });

  it("CA-042 a wrong name answers 400 {code:'confirm-name'} and every row is identical", async () => {
    const ana = await member("Ana", "ana@x.test");
    const fake = makeFakeIdentityProvider();
    const before = await snapshot();
    for (const body of [{ name: "Anna", provider: true }, { provider: true }, { name: 7 }]) {
      const response = await call(handlerWith({ identity: fake }), ana, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "type the account name to confirm",
        code: "confirm-name",
      });
    }
    expect(await snapshot()).toEqual(before);
    expect(fake.discarded).toEqual([]);
  });

  it("CA-043 a correct name without a provider sign-in in the last 5 minutes answers 403 {code:'reauth-required'} and nothing is deleted", async () => {
    const stale = await member("Ana", "ana@x.test", 6 * MIN);
    const fresh = await member("Beto", "beto@x.test");
    const fake = makeFakeIdentityProvider();
    const before = await snapshot();
    const response = await call(handlerWith({ identity: fake }), stale, {
      name: "Ana",
      provider: true,
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "sign in with your provider again first",
      code: "reauth-required",
    });
    // a fresh session that did not ask for the provider proof is refused the same way
    const bare = await call(handlerWith({ identity: fake }), fresh, { name: "Beto" });
    expect(bare.status).toBe(403);
    expect(await bare.json()).toMatchObject({ code: "reauth-required" });
    expect(await snapshot()).toEqual(before);
    expect(fake.discarded).toEqual([]);
  });

  it("CA-043 the window is exactly 5 minutes: 4m59s deletes, 5m01s does not", async () => {
    const inside = await member("Ana", "ana@x.test", 5 * MIN - 1_000);
    expect((await call(handlerWith(), inside, { name: "Ana", provider: true })).status).toBe(200);
    const outside = await member("Beto", "beto@x.test", 5 * MIN + 1_000);
    expect((await call(handlerWith(), outside, { name: "Beto", provider: true })).status).toBe(403);
    expect(await count("profiles", outside.id, "id")).toBe(1);
  });

  it("CA-044 a correct name with a fresh reauth answers 200 {ok:true}, clears the cookie, deletes profile, state, sessions and the auth user", async () => {
    const ana = await member("Ana", "ana@x.test");
    const fake = makeFakeIdentityProvider();
    const response = await call(handlerWith({ identity: fake }), ana, {
      name: "  Ana  ",
      provider: true,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const cleared = response.headers.getSetCookie();
    expect(cleared.some((c) => c.startsWith("gymsid=;") && c.includes("Max-Age=0"))).toBe(true);
    expect(await count("profiles", ana.id, "id")).toBe(0);
    expect(await count("profile_state", ana.id)).toBe(0);
    expect(await count("app_sessions", ana.id)).toBe(0);
    expect(fake.discarded).toEqual([ana.authUserId]);
  });

  it("RF-006 an auth-user delete failure answers 503 and the profile, state and sessions are identical", async () => {
    const ana = await member("Ana", "ana@x.test");
    await member("Beto", "beto@x.test");
    const before = await snapshot();
    const failing = {
      discard: async () => {
        throw new Error("admin api down");
      },
    };
    const response = await call(handlerWith({ identity: failing }), ana, {
      name: "Ana",
      provider: true,
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "service unavailable" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it("CA-076 an auth user already absent (admin 404) answers 200 and the rows are deleted", async () => {
    const ana = await member("Ana", "ana@x.test");
    // The real adapter over an admin client that answers the Supabase 'user not found' 404.
    const identity = makeSupabaseGoogleIdentity({
      createClient: () => {
        throw new Error("not used");
      },
      admin: {
        auth: {
          admin: {
            deleteUser: async () => ({
              data: { user: null },
              error: { status: 404, code: "user_not_found", message: "User not found" },
            }),
          },
        },
      } as never,
    });
    const response = await call(handlerWith({ identity }), ana, { name: "Ana", provider: true });
    expect(response.status).toBe(200);
    expect(await count("profiles", ana.id, "id")).toBe(0);
    expect(await count("profile_state", ana.id)).toBe(0);
    expect(await count("app_sessions", ana.id)).toBe(0);
  });

  it("CA-076 any other admin error answers 503 and mutates nothing", async () => {
    const ana = await member("Ana", "ana@x.test");
    const before = await snapshot();
    for (const status of [401, 403, 429, 500, 503]) {
      const identity = makeSupabaseGoogleIdentity({
        createClient: () => {
          throw new Error("not used");
        },
        admin: {
          auth: {
            admin: {
              deleteUser: async () => ({ data: null, error: { status, message: "boom" } }),
            },
          },
        } as never,
      });
      const response = await call(handlerWith({ identity }), ana, { name: "Ana", provider: true });
      expect(response.status, `admin ${status}`).toBe(503);
      expect(await snapshot()).toEqual(before);
    }
  });

  it("RF-006 an admin delete that never answers is cut off, answers 503, mutates nothing and releases the row locks", async () => {
    const ana = await member("Ana", "ana@x.test");
    const before = await snapshot();
    const hanging = makeSupabaseGoogleIdentity({
      createClient: () => {
        throw new Error("not used");
      },
      admin: {
        auth: { admin: { deleteUser: () => new Promise(() => undefined) } },
      } as never,
      discardTimeoutMs: 50,
    });
    const response = await call(handlerWith({ identity: hanging }), ana, {
      name: "Ana",
      provider: true,
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "service unavailable" });
    expect(await snapshot()).toEqual(before);
    // the FOR UPDATE lock is gone: a retry through a healthy provider converges
    const retry = await call(handlerWith(), ana, { name: "Ana", provider: true });
    expect(retry.status).toBe(200);
  });

  it("CA-076 a bare 404 without the user_not_found code answers 503 and mutates nothing", async () => {
    const ana = await member("Ana", "ana@x.test");
    const before = await snapshot();
    const identity = makeSupabaseGoogleIdentity({
      createClient: () => {
        throw new Error("not used");
      },
      admin: {
        auth: {
          admin: { deleteUser: async () => ({ data: null, error: { status: 404, message: "?" } }) },
        },
      } as never,
    });
    const response = await call(handlerWith({ identity }), ana, { name: "Ana", provider: true });
    expect(response.status).toBe(503);
    expect(await snapshot()).toEqual(before);
  });

  it("RF-006 a reauth with a NEW provider user rewrites profiles.auth_user_id and the delete then discards that fresh id", async () => {
    const ana = await member("Ana", "ana@x.test", 3_600_000);
    const fresh = crypto.randomUUID();
    const freshToken = generateToken();
    const claimed = await profiles.reauth({
      profileId: ana.id,
      identity: {
        providerUserId: fresh,
        subject: `sub-${ana.id}`,
        email: "ana@x.test",
        emailVerified: true,
        claims: { name: "Ana" },
      },
      sessionTokenHash: hashToken(freshToken),
      sessionExpiresAt: new Date(Date.now() + 3_600_000),
      providerAuthAt: new Date(),
      revokeTokenHash: hashToken(ana.token),
    });
    expect(claimed).toBe(true);
    const [row] = await sql<{ auth_user_id: string }[]>`
      select auth_user_id from public.profiles where id = ${ana.id}`;
    expect(row!.auth_user_id).toBe(fresh);
    expect(row!.auth_user_id).not.toBe(ana.authUserId);

    const fake = makeFakeIdentityProvider();
    const response = await call(
      handlerWith({ identity: fake }),
      { ...ana, token: freshToken },
      {
        name: "Ana",
        provider: true,
      },
    );
    expect(response.status).toBe(200);
    expect(fake.discarded).toEqual([fresh]);
  });

  it("RF-006 another profile's rows are untouched", async () => {
    const ana = await member("Ana", "ana@x.test");
    const beto = await member("Beto", "beto@x.test");
    await sql`insert into public.oidc_flows (state_hash, binding_hash, client_hash, mode, profile_id, expires_at)
      values (${hashToken("s-a")}, ${hashToken("b")}, ${hashToken("c")}, 'reauth', ${ana.id}, now() + interval '10 minutes'),
             (${hashToken("s-b")}, ${hashToken("b")}, ${hashToken("c")}, 'reauth', ${beto.id}, now() + interval '10 minutes')`;
    const betoBefore = {
      profile: await sql`select * from public.profiles where id = ${beto.id}`,
      state: await sql`select * from public.profile_state where profile_id = ${beto.id}`,
      sessions: await sql`select * from public.app_sessions where profile_id = ${beto.id}`,
      flows: await sql`select * from public.oidc_flows where profile_id = ${beto.id}`,
    };
    const fake = makeFakeIdentityProvider();
    const response = await call(handlerWith({ identity: fake }), ana, {
      name: "Ana",
      provider: true,
    });
    expect(response.status).toBe(200);
    expect(await count("oidc_flows", ana.id)).toBe(0);
    expect({
      profile: await sql`select * from public.profiles where id = ${beto.id}`,
      state: await sql`select * from public.profile_state where profile_id = ${beto.id}`,
      sessions: await sql`select * from public.app_sessions where profile_id = ${beto.id}`,
      flows: await sql`select * from public.oidc_flows where profile_id = ${beto.id}`,
    }).toEqual(betoBefore);
    expect(fake.discarded).toEqual([ana.authUserId]);
    // Beto's own session still resolves
    expect(
      (await session(new Request(ORIGIN, { headers: { cookie: `gymsid=${beto.token}` } })))
        ?.profileId,
    ).toBe(beto.id);
  });

  it("RF-010 a cross-site delete answers 403 and deletes nothing", async () => {
    const ana = await member("Ana", "ana@x.test");
    const before = await snapshot();
    const fake = makeFakeIdentityProvider();
    const response = await call(
      handlerWith({ identity: fake }),
      ana,
      { name: "Ana", provider: true },
      { "sec-fetch-site": "cross-site" },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "origin-mismatch" });
    expect(await snapshot()).toEqual(before);
    expect(fake.discarded).toEqual([]);
  });

  it("RF-006 a revoked or expired session answers 401 and deletes nothing", async () => {
    const ana = await member("Ana", "ana@x.test");
    await sql`update public.app_sessions set revoked_at = now() where profile_id = ${ana.id}`;
    const before = await snapshot();
    const response = await call(handlerWith(), ana, { name: "Ana", provider: true });
    expect(response.status).toBe(401);
    expect(await snapshot()).toEqual(before);
  });
});

describe("RF-006 POST /api/account/delete (fail closed)", () => {
  const repo = makePostgresAccountRepository(sql);
  const noDiscard = async () => undefined;

  it("RF-006 the atomic claim answers gone for a missing profile and reauth-required for a stale stamp, with zero mutation", async () => {
    const ana = await member("Ana", "ana@x.test");
    await sql`update public.app_sessions set provider_auth_at = now() - interval '6 minutes' where profile_id = ${ana.id}`;
    const before = await snapshot();
    const claim = (profileId: string, token: string) =>
      repo.deleteAccount({
        profileId,
        sessionTokenHash: hashToken(token),
        reauthWindowSeconds: 300,
        discardAuthUser: noDiscard,
      });
    expect(await claim(ana.id, ana.token)).toEqual({ ok: false, reason: "reauth-required" });
    expect(await claim("no-such-profile-id", ana.token)).toEqual({ ok: false, reason: "gone" });
    // a session that is not this profile's, or does not exist, is not a proof
    expect(await claim(ana.id, generateToken())).toEqual({ ok: false, reason: "gone" });
    expect(await snapshot()).toEqual(before);
  });

  it("RF-006 a session revoked after the door check answers gone (401) and nothing is deleted or discarded", async () => {
    const ana = await member("Ana", "ana@x.test");
    const discarded: string[] = [];
    const racing = makeDeleteAccountHandler({
      // The door sees a live session; it is revoked before the transaction claims it.
      session: async (request) => {
        const live = await session(request);
        await sql`update public.app_sessions set revoked_at = now() where profile_id = ${ana.id}`;
        return live;
      },
      profiles,
      repo,
      identity: {
        discard: async ({ providerUserId }) => void discarded.push(providerUserId),
      },
      origin: ORIGIN,
      now: () => new Date(),
    });
    const before = await sql`select * from public.profiles`;
    const response = await call(racing, ana, { name: "Ana", provider: true });
    expect(response.status).toBe(401);
    expect(await sql`select * from public.profiles`).toEqual(before);
    expect(await count("profile_state", ana.id)).toBe(1);
    expect(discarded).toEqual([]);
  });

  it("RF-006 a database failure while deleting rolls every row back; a retry then succeeds", async () => {
    const ana = await member("Ana", "ana@x.test");
    await sql.unsafe(`
      create or replace function public.it_refuse_state_delete() returns trigger language plpgsql as
      $$ begin raise exception 'injected failure'; end $$;
      create trigger it_refuse_state_delete before delete on public.profile_state
        for each row execute function public.it_refuse_state_delete();
    `);
    try {
      const before = await snapshot();
      const fake = makeFakeIdentityProvider();
      await expect(
        call(handlerWith({ identity: fake }), ana, { name: "Ana", provider: true }),
      ).rejects.toThrow();
      expect(await snapshot()).toEqual(before);
      // Admitted state: the provider user was already deleted (the delete runs inside the transaction) before the
      // database failed; the retry below converges because a 404 user_not_found counts as success.
      expect(fake.discarded).toEqual([ana.authUserId]);
    } finally {
      await sql.unsafe(`
        drop trigger if exists it_refuse_state_delete on public.profile_state;
        drop function if exists public.it_refuse_state_delete();
      `);
    }
    // the auth user may already be gone (404 tolerated), so the retry is safe
    const retry = await call(handlerWith(), ana, { name: "Ana", provider: true });
    expect(retry.status).toBe(200);
    expect(await count("profiles", ana.id, "id")).toBe(0);
  });

  it("CA-082 a database outage during delete answers 503, never 401 or 500", async () => {
    const ana = await member("Ana", "ana@x.test");
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const dead = postgres(`postgresql://postgres:postgres@127.0.0.1:${port}/postgres`, {
      max: 1,
      connect_timeout: 3,
      onnotice: () => {},
    });
    try {
      // the session resolves on the live database; the claim's transaction hits the dead one
      const response = await call(handlerWith({ sql: dead }), ana, { name: "Ana", provider: true });
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "service unavailable" });
      expect(await count("profiles", ana.id, "id")).toBe(1);
    } finally {
      await dead.end({ timeout: 1 });
    }
  });
});
