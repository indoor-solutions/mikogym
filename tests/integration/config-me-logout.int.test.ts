import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makePostgresProfileDirectory } from "@/modules/auth/adapters/postgres-profile-directory";
import { makeMeHandler } from "@/modules/auth/http/me";
import { makeConfigHandler } from "@/modules/config/http/config";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { makeLogoutAllHandler, makeLogoutHandler } from "@/modules/session/http/logout";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const ORIGIN = "http://127.0.0.1:3003";
const store = makePostgresSessionStore(sql);
const profiles = makePostgresProfileDirectory(sql);
let allowList = parseAllowList("ana@x.test,beto@x.test");

afterAll(() => sql.end());
beforeEach(async () => {
  await truncateAll(sql);
  allowList = parseAllowList("ana@x.test,beto@x.test");
});

const session = (request: Request) =>
  resolveSession({ store, origin: ORIGIN, allowList }, request.headers.get("cookie"));
const config = makeConfigHandler({ session });
const me = makeMeHandler({ session, profiles });
const logout = makeLogoutHandler({ store, origin: ORIGIN });
const logoutAll = makeLogoutAllHandler({ store, session, origin: ORIGIN });

async function profile(name = "Ana"): Promise<string> {
  const id = newProfileId();
  await sql`insert into public.profiles (id, name, name_key, google_sub) values (${id}, ${name}, ${`k-${id}`}, ${`s-${id}`})`;
  return id;
}

async function signIn(profileId: string, email = "ana@x.test", ttlMs = 60_000): Promise<string> {
  const token = generateToken();
  await store.create({
    tokenHash: hashToken(token),
    profileId,
    admittedEmail: email,
    providerAuthAt: new Date(),
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return token;
}

const get = (path: string, token?: string) =>
  new Request(`${ORIGIN}${path}`, { headers: token ? { cookie: `gymsid=${token}` } : {} });
const post = (path: string, token?: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { ...(token ? { cookie: `gymsid=${token}` } : {}), ...headers },
  });

const DISABLED_KEYS = [
  "media",
  "coach",
  "shared",
  "integrations",
  "trainers",
  "api_tokens",
  "mcp",
  "password_login",
  "invite_only",
];
const NOT_SIGNED_IN = { error: "not signed in" };

describe("RF-003 GET /api/config", () => {
  it("CA-017 without a session answers exactly {allow_guest:false, signed_in:false, oidc:{label:'Google', only:true}, default_lang:'es'}", async () => {
    const response = await config(get("/api/config"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      allow_guest: false,
      signed_in: false,
      oidc: { label: "Google", only: true },
      default_lang: "es",
    });
  });

  it("CA-018 with a valid session signed_in is true and no disabled-feature key appears (media, coach, shared, integrations, trainers, api_tokens, mcp, password_login, invite_only)", async () => {
    const token = await signIn(await profile());
    const body = (await (await config(get("/api/config", token))).json()) as Record<
      string,
      unknown
    >;
    expect(body.signed_in).toBe(true);
    for (const key of DISABLED_KEYS) expect(body).not.toHaveProperty(key);
    expect(Object.keys(body).sort()).toEqual(["allow_guest", "default_lang", "oidc", "signed_in"]);
  });

  it("RF-003 a revoked session cookie gives signed_in:false", async () => {
    const token = await signIn(await profile());
    await store.revoke(hashToken(token));
    expect(
      ((await (await config(get("/api/config", token))).json()) as { signed_in: boolean })
        .signed_in,
    ).toBe(false);
  });

  it("CA-071 a session whose admitted_email was removed from ALLOWED_EMAILS gives signed_in:false", async () => {
    const token = await signIn(await profile(), "ana@x.test");
    allowList = parseAllowList("beto@x.test");
    expect(
      ((await (await config(get("/api/config", token))).json()) as { signed_in: boolean })
        .signed_in,
    ).toBe(false);
  });
});

describe("RF-004 GET /api/me", () => {
  it("CA-021 without a session answers 401 {error:'not signed in'}", async () => {
    const response = await me(get("/api/me"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });

  it("CA-022 with a session answers 200 {user:{id, name, admin:false, oidc:true}} and nothing else", async () => {
    const id = await profile("Ana");
    await profile("Other");
    const token = await signIn(id);
    const response = await me(get("/api/me", token));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: { id, name: "Ana", admin: false, oidc: true } });
  });

  it("CA-011 a revoked cookie answers 401 {error:'not signed in'} on /api/me", async () => {
    const token = await signIn(await profile());
    await store.revoke(hashToken(token));
    const response = await me(get("/api/me", token));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });

  it("CA-011 an expired cookie answers 401 {error:'not signed in'} on /api/me", async () => {
    const token = await signIn(await profile(), "ana@x.test", -1000);
    const response = await me(get("/api/me", token));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });

  it("CA-012 a cookie whose profile was deleted answers 401 {error:'not signed in'} on /api/me", async () => {
    const id = await profile();
    const token = await signIn(id);
    await sql`delete from public.profiles where id = ${id}`;
    const response = await me(get("/api/me", token));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });

  it("CA-071 a removed e-mail answers 401 {error:'not signed in'} on /api/me", async () => {
    const token = await signIn(await profile(), "ana@x.test");
    allowList = parseAllowList("beto@x.test");
    const response = await me(get("/api/me", token));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });
});

describe("RF-002 POST /api/logout", () => {
  it("CA-013 answers 200 {ok:true}, clears both cookie names and the session no longer resolves", async () => {
    const token = await signIn(await profile());
    const response = await logout(post("/api/logout", token));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    expect(cookies.some((c) => c.startsWith("__Host-gymsid=;") && c.includes("Max-Age=0"))).toBe(
      true,
    );
    expect(cookies.some((c) => c.startsWith("gymsid=;") && c.includes("Max-Age=0"))).toBe(true);
    expect(await store.resolve(hashToken(token), allowList)).toBeNull();
  });

  it("RF-002 answers 200 {ok:true} with clearing cookies even without a session", async () => {
    const response = await logout(post("/api/logout"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.getSetCookie()).toHaveLength(2);
  });

  it("CA-063 a cross-site logout answers 403 and the session is untouched", async () => {
    const token = await signIn(await profile());
    const response = await logout(post("/api/logout", token, { "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
    expect(await store.resolve(hashToken(token), allowList)).not.toBeNull();
  });
});

describe("RF-002 POST /api/logout/all", () => {
  it("CA-014 revokes every session of the profile and answers 200 {ok:true}", async () => {
    const id = await profile();
    const a = await signIn(id);
    const b = await signIn(id);
    const response = await logoutAll(post("/api/logout/all", a));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.getSetCookie()).toHaveLength(2);
    expect(await store.resolve(hashToken(a), allowList)).toBeNull();
    expect(await store.resolve(hashToken(b), allowList)).toBeNull();
  });

  it("RF-002 answers 401 without a session", async () => {
    const response = await logoutAll(post("/api/logout/all"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });

  it("RF-002 never touches another profile's sessions", async () => {
    const mine = await signIn(await profile("Ana"));
    const other = await signIn(await profile("Beto"), "beto@x.test");
    await logoutAll(post("/api/logout/all", mine));
    expect(await store.resolve(hashToken(other), allowList)).not.toBeNull();
    const [row] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.app_sessions where revoked_at is null`;
    expect(row!.n).toBe(1);
  });
});
