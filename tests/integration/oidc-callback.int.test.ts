import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makeFakeIdentityProvider } from "@/modules/auth/adapters/fake-identity";
import { makePostgresFlowStore } from "@/modules/auth/adapters/postgres-flow-store";
import { makePostgresProfileDirectory } from "@/modules/auth/adapters/postgres-profile-directory";
import { makeOidcCallbackHandler } from "@/modules/auth/http/oidc-callback";
import { makeOidcStartHandler } from "@/modules/auth/http/oidc-start";
import type { IdentityError, VerifiedIdentity } from "@/modules/auth/ports";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, connectPooled, type Sql } from "./support/db";
import { truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const ORIGIN = "http://127.0.0.1:3003";
const allowList = parseAllowList("ana@x.test,beto@x.test");
const sessions = makePostgresSessionStore(sql);

afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

let counter = 0;
const identity = (over: Partial<VerifiedIdentity> = {}): VerifiedIdentity => ({
  providerUserId: crypto.randomUUID(),
  subject: `sub-${++counter}`,
  email: "ana@x.test",
  emailVerified: true,
  claims: { name: "Ana" },
  ...over,
});

type Outcome = { identity?: VerifiedIdentity; error?: IdentityError };

/** Starts a real flow (start handler + flow store) and returns the callback request pieces. */
async function begin(db: Sql, outcome: Outcome) {
  const fake = makeFakeIdentityProvider(outcome);
  const flows = makePostgresFlowStore(db);
  const startHandler = makeOidcStartHandler({
    identity: fake,
    flows,
    origin: ORIGIN,
    onVercel: false,
    session: async () => null,
  });
  const started = await startHandler(new Request(`${ORIGIN}/api/oidc/start?mode=web`));
  const callbackUrl = new URL(started.headers.get("location")!);
  const binding = started.headers.getSetCookie()[0]!.split(";")[0]!.split("=")[1]!;
  const callback = makeOidcCallbackHandler({
    identity: fake,
    flows,
    profiles: makePostgresProfileDirectory(db),
    origin: ORIGIN,
    allowList,
  });
  return { fake, callback, url: callbackUrl, binding };
}

const call = (
  callback: (request: Request) => Promise<Response>,
  url: URL | string,
  cookie?: string,
) => callback(new Request(url, { headers: cookie ? { cookie } : {} }));

const count = async (table: string) =>
  (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from public.${table}`))[0]!.n;
const location = (response: Response) => response.headers.get("location");
const setCookies = (response: Response) => response.headers.getSetCookie();
const sessionCookie = (response: Response) =>
  setCookies(response).find(
    (cookie) => cookie.startsWith("gymsid=") && !cookie.includes("Max-Age=0"),
  );

async function signedIn(outcome: Outcome) {
  const flow = await begin(sql, outcome);
  const response = await call(flow.callback, flow.url, `gymoidc=${flow.binding}`);
  return { ...flow, response };
}

describe("RF-001 callback, web mode", () => {
  it("CA-001 a verified listed e-mail gets 302 /?oidc=signed-in#/ and a session cookie", async () => {
    const { response } = await signedIn({ identity: identity() });
    expect(response.status).toBe(302);
    expect(location(response)).toBe(`${ORIGIN}/?oidc=signed-in#/`);
    const cookie = sessionCookie(response)!;
    expect(cookie).toMatch(
      /^gymsid=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=7776000; HttpOnly; SameSite=Lax$/,
    );
    expect(
      setCookies(response).some((c) => c.startsWith("gymoidc=;") && c.includes("Max-Age=0")),
    ).toBe(true);
    const token = cookie.split(";")[0]!.split("=")[1]!;
    expect((await sessions.resolve(hashToken(token), allowList))?.profileId).toMatch(
      /^[A-Za-z0-9_-]{16}$/,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("CA-002 an unlisted e-mail gets 302 /?oidc-error=group#/, no cookie, no app_sessions row, no profile, auth user discarded", async () => {
    const who = identity({ email: "eve@x.test" });
    const { response, fake } = await signedIn({ identity: who });
    expect(location(response)).toBe(`${ORIGIN}/?oidc-error=group#/`);
    expect(sessionCookie(response)).toBeUndefined();
    expect(await count("app_sessions")).toBe(0);
    expect(await count("profiles")).toBe(0);
    expect(fake.discarded).toEqual([who.providerUserId]);
  });

  it("CA-003 a listed e-mail in other letter case is admitted", async () => {
    const { response } = await signedIn({ identity: identity({ email: "ANA@X.Test" }) });
    expect(location(response)).toBe(`${ORIGIN}/?oidc=signed-in#/`);
  });

  it("CA-004 an unverified listed e-mail is denied exactly as CA-002", async () => {
    const who = identity({ emailVerified: false });
    const { response, fake } = await signedIn({ identity: who });
    expect(location(response)).toBe(`${ORIGIN}/?oidc-error=group#/`);
    expect(sessionCookie(response)).toBeUndefined();
    expect(await count("profiles")).toBe(0);
    expect(fake.discarded).toEqual([who.providerUserId]);
  });

  it("CA-090 a known subject refused as group has all its sessions revoked (revoked_at set) and an unknown subject creates nothing", async () => {
    const first = identity();
    const ok = await signedIn({ identity: first });
    const token = sessionCookie(ok.response)!.split(";")[0]!.split("=")[1]!;
    const refused = await signedIn({ identity: { ...first, email: "eve@x.test" } });
    expect(location(refused.response)).toBe(`${ORIGIN}/?oidc-error=group#/`);
    const [row] = await sql<{ revoked_at: Date | null }[]>`
      select revoked_at from public.app_sessions where token_hash = ${hashToken(token)}`;
    expect(row!.revoked_at).not.toBeNull();
    const before = await count("profiles");
    await signedIn({ identity: identity({ email: "eve@x.test" }) });
    expect(await count("profiles")).toBe(before);
  });

  it("CA-090 re-adding a removed email does not revive a session that was refused", async () => {
    const first = identity();
    const ok = await signedIn({ identity: first });
    const token = sessionCookie(ok.response)!.split(";")[0]!.split("=")[1]!;
    await signedIn({ identity: { ...first, email: "eve@x.test" } });
    expect(await sessions.resolve(hashToken(token), allowList)).toBeNull();
  });

  it("CA-005 a known subject returning with a different still-listed e-mail enters the same profile", async () => {
    const first = identity();
    const a = await signedIn({ identity: first });
    const b = await signedIn({ identity: { ...first, email: "beto@x.test" } });
    expect(location(b.response)).toBe(`${ORIGIN}/?oidc=signed-in#/`);
    expect(await count("profiles")).toBe(1);
    const rows = await sql<
      { admitted_email: string }[]
    >`select admitted_email from public.app_sessions order by created_at`;
    expect(rows.map((row) => row.admitted_email)).toEqual(["ana@x.test", "beto@x.test"]);
    expect(a.response.status).toBe(302);
  });

  it("CA-006 unknown, used, expired state or a missing or mismatching flow cookie gets oidc-error=state and no session", async () => {
    const stateUrl = `${ORIGIN}/?oidc-error=state#/`;
    const unknown = await begin(sql, { identity: identity() });
    const forged = new URL(unknown.url);
    forged.searchParams.set("state", "x".repeat(43));
    expect(location(await call(unknown.callback, forged, `gymoidc=${unknown.binding}`))).toBe(
      stateUrl,
    );

    const noCookie = await begin(sql, { identity: identity() });
    expect(location(await call(noCookie.callback, noCookie.url))).toBe(stateUrl);

    const wrong = await begin(sql, { identity: identity() });
    expect(location(await call(wrong.callback, wrong.url, "gymoidc=not-the-binding"))).toBe(
      stateUrl,
    );

    const expired = await begin(sql, { identity: identity() });
    await sql`update public.oidc_flows set expires_at = now() - interval '1 second'`;
    expect(location(await call(expired.callback, expired.url, `gymoidc=${expired.binding}`))).toBe(
      stateUrl,
    );

    expect(await count("app_sessions")).toBe(0);
    expect(await count("profiles")).toBe(0);
  });

  it("CA-006 a replayed callback with the same state is refused and leaves app_sessions unchanged", async () => {
    const flow = await begin(sql, { identity: identity() });
    const cookie = `gymoidc=${flow.binding}`;
    expect(location(await call(flow.callback, flow.url, cookie))).toBe(
      `${ORIGIN}/?oidc=signed-in#/`,
    );
    const rows = await count("app_sessions");
    expect(location(await call(flow.callback, flow.url, cookie))).toBe(
      `${ORIGIN}/?oidc-error=state#/`,
    );
    expect(await count("app_sessions")).toBe(rows);
  });

  it("CA-007 error=access_denied with a valid claimed state gets oidc-error=cancelled", async () => {
    const flow = await begin(sql, { identity: identity() });
    flow.url.searchParams.delete("code");
    flow.url.searchParams.set("error", "access_denied");
    const response = await call(flow.callback, flow.url, `gymoidc=${flow.binding}`);
    expect(location(response)).toBe(`${ORIGIN}/?oidc-error=cancelled#/`);
    flow.url.searchParams.set("error", "server_error");
    const other = await begin(sql, { identity: identity() });
    other.url.searchParams.set("error", "server_error");
    expect(location(await call(other.callback, other.url, `gymoidc=${other.binding}`))).toBe(
      `${ORIGIN}/?oidc-error=provider#/`,
    );
  });

  it("CA-078 a forged callback with error=access_denied and no or unknown state gets oidc-error=state", async () => {
    const flow = await begin(sql, { identity: identity() });
    const noState = `${ORIGIN}/api/oidc/callback?error=access_denied`;
    const unknown = `${ORIGIN}/api/oidc/callback?error=access_denied&state=nope`;
    expect(location(await call(flow.callback, noState))).toBe(`${ORIGIN}/?oidc-error=state#/`);
    expect(location(await call(flow.callback, unknown, `gymoidc=${flow.binding}`))).toBe(
      `${ORIGIN}/?oidc-error=state#/`,
    );
  });

  it("CA-071 the created session stores admitted_email equal to the verified lower-cased Google e-mail", async () => {
    await signedIn({ identity: identity({ email: "ANA@X.Test" }) });
    const [row] = await sql<
      { admitted_email: string }[]
    >`select admitted_email from public.app_sessions`;
    expect(row!.admitted_email).toBe("ana@x.test");
  });

  it("RF-001 exchange failure gets oidc-error=token; other provider errors get oidc-error=provider", async () => {
    const token = await signedIn({ error: { kind: "exchange_failed" } });
    expect(location(token.response)).toBe(`${ORIGIN}/?oidc-error=token#/`);
    const pkce = await signedIn({ error: { kind: "pkce_missing" } });
    expect(location(pkce.response)).toBe(`${ORIGIN}/?oidc-error=state#/`);
    const other = await signedIn({
      error: { kind: "provider_error", providerUserId: "00000000-0000-4000-8000-0000000000aa" },
    });
    expect(location(other.response)).toBe(`${ORIGIN}/?oidc-error=provider#/`);
    expect(other.fake.discarded).toEqual(["00000000-0000-4000-8000-0000000000aa"]);
    expect(await count("app_sessions")).toBe(0);
  });

  it("RF-001 a reauth flow is refused (link-expired) until the reauth callback exists", async () => {
    const flow = await begin(sql, { identity: identity() });
    await sql`update public.oidc_flows set mode = 'reauth'`;
    const response = await call(flow.callback, flow.url, `gymoidc=${flow.binding}`);
    expect(location(response)).toBe(`${ORIGIN}/?oidc-error=link-expired#/settings/account`);
    expect(await count("app_sessions")).toBe(0);
  });
});

describe("RF-004 first login", () => {
  it("CA-023 creates a profile with a 16-char base64url id and the claims-derived name", async () => {
    await signedIn({ identity: identity({ claims: { name: "Ana Pérez" } }) });
    const [row] = await sql<
      { id: string; name: string; name_key: string; auth_user_id: string | null }[]
    >`
      select id, name, name_key, auth_user_id::text from public.profiles`;
    expect(row!.id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(row!.name).toBe("Ana Pérez");
    expect(row!.name_key).toBe("ana pérez");
  });

  it("CA-024 a second profile with the same name gets ' 2' (two concurrent first logins never share a name_key)", async () => {
    await signedIn({ identity: identity({ claims: { name: "Ana" } }) });
    await signedIn({ identity: identity({ claims: { name: "Ana" } }) });
    const [a, b] = await Promise.all([
      begin(sql, { identity: identity({ claims: { name: "Ana" } }) }),
      begin(sql, { identity: identity({ claims: { name: "Ana" } }) }),
    ]);
    await Promise.all([
      call(a.callback, a.url, `gymoidc=${a.binding}`),
      call(b.callback, b.url, `gymoidc=${b.binding}`),
    ]);
    const rows = await sql<{ name: string }[]>`select name from public.profiles order by name`;
    expect(rows.map((row) => row.name)).toEqual(["Ana", "Ana 2", "Ana 3", "Ana 4"]);
    expect(new Set(rows.map((row) => row.name)).size).toBe(4);
  });

  it("CA-024 @pooled the naming race holds through the local transaction-mode pooler (prepare:false) and a unique-violation retry uses a SAVEPOINT", async () => {
    const pooled = connectPooled();
    try {
      const flows = await Promise.all(
        Array.from({ length: 4 }, () =>
          begin(pooled, { identity: identity({ claims: { name: "Bea" } }) }),
        ),
      );
      const responses = await Promise.all(
        flows.map((flow) => call(flow.callback, flow.url, `gymoidc=${flow.binding}`)),
      );
      for (const response of responses)
        expect(location(response)).toBe(`${ORIGIN}/?oidc=signed-in#/`);
      const rows = await sql<{ name: string }[]>`select name from public.profiles order by name`;
      expect(rows.map((row) => row.name)).toEqual(["Bea", "Bea 2", "Bea 3", "Bea 4"]);

      // A name_key already taken behind the directory's back (stale read) is retried inside a SAVEPOINT: the
      // transaction survives the unique violation and the second attempt takes the next free name.
      const directory = makePostgresProfileDirectory(pooled, {
        afterNameChosen: async (db, name) => {
          if (name === "Cleo") {
            await sql`insert into public.profiles (id, name, name_key, google_sub) values (${newProfileId()}, 'Cleo', 'cleo', 'sub-other')`;
          }
        },
      });
      const result = await directory.signIn({
        identity: identity({ claims: { name: "Cleo" } }),
        sessionTokenHash: hashToken(generateToken()),
        sessionExpiresAt: new Date(Date.now() + 60_000),
        providerAuthAt: new Date(),
        revokeTokenHash: null,
        newProfileId,
        suffix: () => "zz",
      });
      expect(result.created).toBe(true);
      const [cleo] = await sql<
        { name: string }[]
      >`select name from public.profiles where id = ${result.profileId}`;
      expect(cleo!.name).toBe("Cleo 2");
    } finally {
      await pooled.end();
    }
  });

  it("CA-026 a repeated sign-in of the same subject creates no new profile", async () => {
    const who = identity();
    await signedIn({ identity: who });
    await signedIn({ identity: who });
    expect(await count("profiles")).toBe(1);
    expect(await count("app_sessions")).toBe(2);
  });

  it("RF-002 signing in revokes the session already in the cookie", async () => {
    const who = identity();
    const first = await signedIn({ identity: who });
    const oldToken = sessionCookie(first.response)!.split(";")[0]!.split("=")[1]!;
    const flow = await begin(sql, { identity: who });
    await call(flow.callback, flow.url, `gymoidc=${flow.binding}; gymsid=${oldToken}`);
    expect(await sessions.resolve(hashToken(oldToken), allowList)).toBeNull();
  });
});

describe("RF-002 issue (fail closed)", () => {
  it("RF-002 a database failure during sign-in sets no cookie and creates no profile (row counts identical)", async () => {
    await sql.unsafe(`
      create or replace function public.it_refuse_sessions() returns trigger language plpgsql as
      $$ begin raise exception 'injected failure'; end $$;
      create trigger it_refuse_sessions before insert on public.app_sessions
        for each row execute function public.it_refuse_sessions();
    `);
    try {
      const who = identity();
      const flow = await begin(sql, { identity: who });
      const before = { profiles: await count("profiles"), sessions: await count("app_sessions") };
      const response = await call(flow.callback, flow.url, `gymoidc=${flow.binding}`);
      expect(location(response)).toBe(`${ORIGIN}/?oidc-error=provider#/`);
      expect(sessionCookie(response)).toBeUndefined();
      expect(await count("profiles")).toBe(before.profiles);
      expect(await count("app_sessions")).toBe(before.sessions);
      // A brand-new auth user is discarded, since no profile references it.
      expect(flow.fake.discarded).toEqual([who.providerUserId]);
    } finally {
      await sql.unsafe(`
        drop trigger if exists it_refuse_sessions on public.app_sessions;
        drop function if exists public.it_refuse_sessions();
      `);
    }
  });

  it("RF-002 a database failure for a returning user never discards the auth user their profile references", async () => {
    const who = identity();
    await signedIn({ identity: who });
    await sql`update public.profiles set auth_user_id = ${crypto.randomUUID()}`;
    const [row] = await sql<
      { auth_user_id: string }[]
    >`select auth_user_id::text from public.profiles`;
    const auth_user_id = row!.auth_user_id;
    await sql.unsafe(`
      create or replace function public.it_refuse_sessions() returns trigger language plpgsql as
      $$ begin raise exception 'injected failure'; end $$;
      create trigger it_refuse_sessions before insert on public.app_sessions
        for each row execute function public.it_refuse_sessions();
    `);
    try {
      const flow = await begin(sql, { identity: { ...who, providerUserId: auth_user_id } });
      const response = await call(flow.callback, flow.url, `gymoidc=${flow.binding}`);
      expect(location(response)).toBe(`${ORIGIN}/?oidc-error=provider#/`);
      expect(flow.fake.discarded).toEqual([]);
    } finally {
      await sql.unsafe(`
        drop trigger if exists it_refuse_sessions on public.app_sessions;
        drop function if exists public.it_refuse_sessions();
      `);
    }
  });
});
