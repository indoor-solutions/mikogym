import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList, type AllowList } from "@mikogym/domain";
import { makeFakeIdentityProvider } from "@/modules/auth/adapters/fake-identity";
import { makePostgresFlowStore } from "@/modules/auth/adapters/postgres-flow-store";
import { makePostgresProfileDirectory } from "@/modules/auth/adapters/postgres-profile-directory";
import { createSupabaseGoogleIdentity } from "@/modules/auth/adapters/supabase-google-identity";
import { makeOidcCallbackHandler } from "@/modules/auth/http/oidc-callback";
import { makeOidcStartHandler } from "@/modules/auth/http/oidc-start";
import type { VerifiedIdentity } from "@/modules/auth/ports";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { lockWaiters } from "./support/concurrency";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const ORIGIN = "http://127.0.0.1:3003";
const FULL = parseAllowList("ana@x.test,beto@x.test");
const sessions = makePostgresSessionStore(sql);
const directory = makePostgresProfileDirectory(sql);
const flows = makePostgresFlowStore(sql);

afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

let counter = 0;
const identity = (over: Partial<VerifiedIdentity> = {}): VerifiedIdentity => ({
  providerUserId: crypto.randomUUID(),
  subject: `sub-${++counter}`,
  email: "ana@x.test",
  emailVerified: true,
  claims: { name: `Person ${counter}` },
  ...over,
});

/** A signed-in profile whose session was provider-authenticated an hour ago (so freshness is observable). */
async function member(over: Partial<VerifiedIdentity> = {}) {
  const who = identity(over);
  const token = generateToken();
  const { profileId } = await directory.signIn({
    identity: who,
    sessionTokenHash: hashToken(token),
    sessionExpiresAt: new Date(Date.now() + 3_600_000),
    providerAuthAt: new Date(Date.now() - 3_600_000),
    revokeTokenHash: null,
    newProfileId,
    suffix: () => "ab",
  });
  return { who, token, profileId };
}
type Member = Awaited<ReturnType<typeof member>>;

/** A second live session of the same profile. */
async function anotherSession(m: Member) {
  const token = generateToken();
  await directory.signIn({
    identity: m.who,
    sessionTokenHash: hashToken(token),
    sessionExpiresAt: new Date(Date.now() + 3_600_000),
    providerAuthAt: new Date(Date.now() - 3_600_000),
    revokeTokenHash: null,
    newProfileId,
    suffix: () => "ab",
  });
  return token;
}

const sessionResolver = (list: AllowList) => (request: Request) =>
  resolveSession(
    { store: sessions, origin: ORIGIN, allowList: list },
    request.headers.get("cookie"),
  );

type Options = {
  /** Who Google answers as on the way back (defaults to the member). */
  fresh?: VerifiedIdentity;
  /** The allow-list at the callback (defaults to both listed). */
  list?: AllowList;
  /** The browser's session cookie at the callback (defaults to the member's own). */
  cookieToken?: string | null;
  /** Start the flow without a session (a hand-made flow row then carries `profileId`). */
  startToken?: string | null;
  /** The profile directory at the callback (defaults to the real one); a seam to race a revocation in. */
  profiles?: typeof directory;
};

/** Starts a real reauth flow (start handler + flow store) and returns the callback request pieces. */
async function begin(m: Member, options: Options = {}) {
  const fake = makeFakeIdentityProvider({ identity: options.fresh ?? m.who });
  const startToken = options.startToken === undefined ? m.token : options.startToken;
  const start = makeOidcStartHandler({
    identity: fake,
    flows,
    origin: ORIGIN,
    onVercel: false,
    session: sessionResolver(FULL),
  });
  const started = await start(
    new Request(`${ORIGIN}/api/oidc/start?mode=reauth`, {
      headers: startToken ? { cookie: `gymsid=${startToken}` } : {},
    }),
  );
  const url = new URL(started.headers.get("location")!);
  const binding = started.headers.getSetCookie()[0]!.split(";")[0]!.split("=")[1]!;
  const list = options.list ?? FULL;
  const callback = makeOidcCallbackHandler({
    identity: fake,
    flows,
    profiles: options.profiles ?? directory,
    origin: ORIGIN,
    allowList: list,
    session: sessionResolver(list),
  });
  const cookieToken = options.cookieToken === undefined ? m.token : options.cookieToken;
  const cookie = `gymoidc=${binding}${cookieToken ? `; gymsid=${cookieToken}` : ""}`;
  return {
    fake,
    started,
    callback,
    run: () => callback(new Request(url, { headers: { cookie } })),
  };
}

const count = async (table: string) =>
  (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from public.${table}`))[0]!.n;
const location = (response: Response) => response.headers.get("location");
const newSessionToken = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("gymsid=") && !cookie.includes("Max-Age=0"))
    ?.split(";")[0]!
    .split("=")[1];
const sessionRows = () =>
  sql<
    {
      token_hash: Buffer;
      provider_auth_at: Date;
      revoked_at: Date | null;
      admitted_email: string;
    }[]
  >`
    select token_hash, provider_auth_at, revoked_at, admitted_email from public.app_sessions order by created_at, token_hash`;
const GROUP = `${ORIGIN}/?oidc-error=group#/settings/account`;
const LINK_EXPIRED = `${ORIGIN}/?oidc-error=link-expired#/settings/account`;
const WRONG = `${ORIGIN}/?oidc-error=wrong-account#/settings/account`;

describe("RF-006 reauth", () => {
  it("CA-046 mode=reauth without a session redirects with oidc-error=link-expired", async () => {
    const m = await member();
    // start without a session: refused before any flow exists
    const start = makeOidcStartHandler({
      identity: makeFakeIdentityProvider(),
      flows,
      origin: ORIGIN,
      onVercel: false,
      session: sessionResolver(FULL),
    });
    const refused = await start(new Request(`${ORIGIN}/api/oidc/start?mode=reauth`));
    expect(location(refused)).toBe(LINK_EXPIRED);
    expect(await count("oidc_flows")).toBe(0);

    // callback without the browser's session: a real reauth flow, but nobody is signed in any more
    const flow = await begin(m, { cookieToken: null });
    const response = await flow.run();
    expect(location(response)).toBe(LINK_EXPIRED);
    expect(newSessionToken(response)).toBeUndefined();
    expect(await sessionRows()).toHaveLength(1);
  });

  it("CA-045 another Google subject gets oidc-error=wrong-account#/settings/account and provider_auth_at is unchanged", async () => {
    const m = await member();
    const other = identity({ email: "beto@x.test" });
    const before = await sessionRows();
    const flow = await begin(m, { fresh: other });
    const response = await flow.run();
    expect(location(response)).toBe(WRONG);
    expect(newSessionToken(response)).toBeUndefined();
    expect(await sessionRows()).toEqual(before);
    // nobody references that auth user: it is discarded and no profile was created for the stranger
    expect(flow.fake.discarded).toEqual([other.providerUserId]);
    expect(await count("profiles")).toBe(1);
  });

  it("CA-045 the other subject's own profile and auth user are left untouched", async () => {
    const m = await member();
    const b = await member({ email: "beto@x.test" });
    const profilesBefore = await sql`select * from public.profiles order by id`;
    const sessionsBefore = await sessionRows();
    const flow = await begin(m, { fresh: b.who });
    const response = await flow.run();
    expect(location(response)).toBe(WRONG);
    expect(flow.fake.discarded).toEqual([]);
    expect(await sql`select * from public.profiles order by id`).toEqual(profilesBefore);
    expect(await sessionRows()).toEqual(sessionsBefore);
  });

  it("CA-047 a correct reauth redirects to /?oidc=confirmed#/settings/account with a new session cookie carrying a fresh provider_auth_at", async () => {
    const m = await member();
    const flow = await begin(m);
    const response = await flow.run();
    expect(response.status).toBe(302);
    expect(location(response)).toBe(`${ORIGIN}/?oidc=confirmed#/settings/account`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const token = newSessionToken(response)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const fresh = await sessions.resolve(hashToken(token), FULL);
    expect(fresh?.profileId).toBe(m.profileId);
    expect(Date.now() - fresh!.providerAuthAt.getTime()).toBeLessThan(30_000);
    // the old session is revoked, nothing was discarded (a successful reauth never discards)
    expect(await sessions.resolve(hashToken(m.token), FULL)).toBeNull();
    expect(flow.fake.discarded).toEqual([]);
    expect(await count("profiles")).toBe(1);
  });

  it("RF-006 reauth adds prompt=select_account (and never prompt=login) to the provider request", async () => {
    const m = await member();
    const supabase = createSupabaseGoogleIdentity({
      url: "http://127.0.0.1:55621",
      publishableKey: "pk-test",
      secretKey: "sk-test",
    });
    const start = makeOidcStartHandler({
      identity: supabase,
      flows,
      origin: ORIGIN,
      onVercel: false,
      session: sessionResolver(FULL),
    });
    const response = await start(
      new Request(`${ORIGIN}/api/oidc/start?mode=reauth`, {
        headers: { cookie: `gymsid=${m.token}` },
      }),
    );
    const url = new URL(location(response)!);
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.toString()).not.toContain("prompt=login");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("CA-077 reauth after logout-all mints no session", async () => {
    const m = await member();
    const flow = await begin(m);
    await sessions.revokeAllForProfile(m.profileId);
    const before = await sessionRows();
    const response = await flow.run();
    expect(location(response)).toBe(LINK_EXPIRED);
    expect(newSessionToken(response)).toBeUndefined();
    expect(await sessionRows()).toEqual(before);
  });

  it("CA-077 reauth after removal from ALLOWED_EMAILS is rejected and mints no session", async () => {
    const m = await member();
    const flow = await begin(m, { list: parseAllowList("beto@x.test") });
    const response = await flow.run();
    expect(location(response)).toBe(LINK_EXPIRED);
    expect(newSessionToken(response)).toBeUndefined();
    expect(await count("app_sessions")).toBe(1);
  });

  it("CA-077 a session of another profile than the flow's gets link-expired and mints no session", async () => {
    const a = await member();
    const b = await member({ email: "beto@x.test" });
    const flow = await begin(a, { cookieToken: b.token });
    const response = await flow.run();
    expect(location(response)).toBe(LINK_EXPIRED);
    expect(newSessionToken(response)).toBeUndefined();
    expect(await count("app_sessions")).toBe(2);
  });

  it("CA-087 reauth whose fresh Google email is unlisted or unverified mints no session (group)", async () => {
    for (const over of [{ email: "eve@x.test" }, { emailVerified: false }]) {
      const m = await member();
      const before = await sessionRows();
      const fresh = { ...m.who, ...over };
      const flow = await begin(m, { fresh });
      const response = await flow.run();
      expect(location(response)).toBe(GROUP);
      expect(newSessionToken(response)).toBeUndefined();
      const after = await sessionRows();
      expect(after).toHaveLength(before.length); // no new app_sessions row
      for (const [index, row] of after.entries()) {
        expect(row.provider_auth_at).toEqual(before[index]!.provider_auth_at);
      }
      // the profile references this auth user, so it is NOT discarded
      expect(flow.fake.discarded).toEqual([]);
      await truncateAll(sql);
    }
  });

  it("CA-087 a successful reauth stores admitted_email equal to the fresh verified lower-cased Google e-mail", async () => {
    const m = await member();
    const flow = await begin(m, { fresh: { ...m.who, email: "BETO@X.Test" } });
    const response = await flow.run();
    expect(location(response)).toBe(`${ORIGIN}/?oidc=confirmed#/settings/account`);
    const token = newSessionToken(response)!;
    const fresh = await sessions.resolve(hashToken(token), FULL);
    expect(fresh?.admittedEmail).toBe("beto@x.test");
    const rows = await sql<{ admitted_email: string }[]>`
      select admitted_email from public.app_sessions where token_hash = ${hashToken(token)}`;
    expect(rows[0]!.admitted_email).toBe("beto@x.test");
  });

  it("CA-090 a reauth refused as group revokes the profile's sessions and a re-added email does not revive them", async () => {
    const m = await member();
    const second = await anotherSession(m);
    const flow = await begin(m, { fresh: { ...m.who, email: "eve@x.test" } });
    const response = await flow.run();
    expect(location(response)).toBe(GROUP);
    const rows = await sessionRows();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.revoked_at !== null)).toBe(true);
    // ana is still listed here: only the revocation itself keeps these sessions dead
    for (const token of [m.token, second]) {
      expect(
        await sessions.resolve(hashToken(token), parseAllowList("ana@x.test,eve@x.test")),
      ).toBeNull();
    }
  });
});

describe("RF-006 reauth (fail closed)", () => {
  it("RF-006 a database failure during reauth sets no cookie and leaves the sessions identical", async () => {
    const m = await member();
    const flow = await begin(m);
    const before = await sessionRows();
    await sql.unsafe(`
      create or replace function public.it_refuse_sessions() returns trigger language plpgsql as
      $$ begin raise exception 'injected failure'; end $$;
      create trigger it_refuse_sessions before insert on public.app_sessions
        for each row execute function public.it_refuse_sessions();
    `);
    try {
      const response = await flow.run();
      expect(location(response)).toBe(`${ORIGIN}/?oidc-error=provider#/settings/account`);
      expect(newSessionToken(response)).toBeUndefined();
      expect(await sessionRows()).toEqual(before);
      expect(await sessions.resolve(hashToken(m.token), FULL)).not.toBeNull();
      // the profile references the auth user, so it is never discarded on a failure
      expect(flow.fake.discarded).toEqual([]);
    } finally {
      await sql.unsafe(`
        drop trigger if exists it_refuse_sessions on public.app_sessions;
        drop function if exists public.it_refuse_sessions();
      `);
    }
  });

  it("RF-006 the atomic reauth claim refuses a subject the profile does not hold and creates nothing", async () => {
    const m = await member();
    const before = await sessionRows();
    const attempt = (subject: string, profileId: string) =>
      directory.reauth({
        profileId,
        identity: { ...m.who, subject },
        sessionTokenHash: hashToken(generateToken()),
        sessionExpiresAt: new Date(Date.now() + 60_000),
        providerAuthAt: new Date(),
        revokeTokenHash: hashToken(m.token),
      });
    expect(await attempt("someone-else", m.profileId)).toBe(false);
    expect(await attempt(m.who.subject, "no-such-profile-id")).toBe(false);
    expect(await sessionRows()).toEqual(before);
    expect(await sessions.resolve(hashToken(m.token), FULL)).not.toBeNull();
  });

  it("CA-077 a held session revoked after the door check mints no session (claim re-checks the held session)", async () => {
    const m = await member();
    const racing = {
      ...directory,
      // The door saw a live session; logout-all from another device lands before the claim's transaction.
      reauth: async (input: Parameters<typeof directory.reauth>[0]) => {
        await sessions.revokeAllForProfile(m.profileId);
        return directory.reauth(input);
      },
    };
    const flow = await begin(m, { profiles: racing });
    const before = await sessionRows();
    const response = await flow.run();
    expect(location(response)).toBe(LINK_EXPIRED);
    expect(newSessionToken(response)).toBeUndefined();
    expect(await sessionRows()).toEqual(
      before.map((row) => ({ ...row, revoked_at: expect.any(Date) })),
    );
    expect(await count("app_sessions")).toBe(1);
  });

  /**
   * Deterministic two-connection race. A second transaction (the holder) runs `holderWork` and stays open;
   * `operation` is started on the shared pool and observed either blocked behind the holder or already settled
   * (no lock to wait on); only then is the holder committed.
   */
  async function raceAgainstOpenTx(
    holderWork: (tx: typeof sql) => Promise<void>,
    operation: () => Promise<unknown>,
  ) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let ready!: () => void;
    const readyPromise = new Promise<void>((resolve) => (ready = resolve));
    let holderPid = 0;
    const holder = sql.begin(async (tx) => {
      const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      holderPid = row!.pid;
      await holderWork(tx as unknown as typeof sql);
      ready();
      await gate;
    });
    await readyPromise;
    let settled = false;
    const started = operation().then(() => (settled = true));
    const deadline = Date.now() + 15_000;
    while (!settled && (await lockWaiters(sql, holderPid)) < 1) {
      if (Date.now() > deadline) throw new Error("operation neither blocked nor settled");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    release();
    await holder;
    await started;
  }

  it("CA-077 logout-all racing a reauth that holds the profile lock queues behind it and leaves no live session", async () => {
    const m = await member();
    const minted = hashToken(generateToken());
    await raceAgainstOpenTx(
      async (tx) => {
        // What reauth does under its profile lock: claim the row, then mint the new session (uncommitted).
        await tx`select id from public.profiles where id = ${m.profileId} for update`;
        await tx`
          insert into public.app_sessions (token_hash, profile_id, admitted_email, provider_auth_at, expires_at)
          values (${minted}, ${m.profileId}, 'ana@x.test', now(), now() + interval '1 hour')
        `;
      },
      () => sessions.revokeAllForProfile(m.profileId),
    );
    const live = await sql`
      select 1 from public.app_sessions
      where profile_id = ${m.profileId} and revoked_at is null and expires_at > now()
    `;
    expect(live).toHaveLength(0);
    expect(await sessions.resolve(minted, FULL)).toBeNull();
  });

  it("CA-077 a single-session revoke racing a reauth of that held session makes the reauth refuse and mint nothing", async () => {
    const m = await member();
    const before = await count("app_sessions");
    let result: boolean | undefined;
    await raceAgainstOpenTx(
      async (tx) => {
        // The held session is being revoked (uncommitted) when the reauth claim starts.
        await tx`update public.app_sessions set revoked_at = now() where token_hash = ${hashToken(m.token)}`;
      },
      async () => {
        result = await directory.reauth({
          profileId: m.profileId,
          identity: m.who,
          sessionTokenHash: hashToken(generateToken()),
          sessionExpiresAt: new Date(Date.now() + 60_000),
          providerAuthAt: new Date(),
          revokeTokenHash: hashToken(m.token),
        });
      },
    );
    expect(result).toBe(false);
    expect(await count("app_sessions")).toBe(before);
  });

  it("CA-077 the atomic reauth claim refuses a revoked, expired, absent or foreign held session and creates nothing", async () => {
    const m = await member();
    const b = await member({ email: "beto@x.test" });
    const attempt = (held: Buffer | null) =>
      directory.reauth({
        profileId: m.profileId,
        identity: m.who,
        sessionTokenHash: hashToken(generateToken()),
        sessionExpiresAt: new Date(Date.now() + 60_000),
        providerAuthAt: new Date(),
        revokeTokenHash: held,
      });
    const before = await sessionRows();
    expect(await attempt(null)).toBe(false);
    expect(await attempt(hashToken(generateToken()))).toBe(false);
    expect(await attempt(hashToken(b.token))).toBe(false); // another profile's session
    await sql`update public.app_sessions set expires_at = now() - interval '1 second' where profile_id = ${m.profileId}`;
    expect(await attempt(hashToken(m.token))).toBe(false);
    await sql`update public.app_sessions set expires_at = now() + interval '1 hour', revoked_at = now() where profile_id = ${m.profileId}`;
    expect(await attempt(hashToken(m.token))).toBe(false);
    expect(await count("app_sessions")).toBe(before.length);
  });
});
