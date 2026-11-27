import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makeFakeIdentityProvider } from "@/modules/auth/adapters/fake-identity";
import { makePostgresFlowStore } from "@/modules/auth/adapters/postgres-flow-store";
import { createSupabaseGoogleIdentity } from "@/modules/auth/adapters/supabase-google-identity";
import { makeOidcStartHandler } from "@/modules/auth/http/oidc-start";
import type { IdentityProvider } from "@/modules/auth/ports";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const sessions = makePostgresSessionStore(sql);
const allowList = parseAllowList("ana@x.test");
const HTTP_ORIGIN = "http://127.0.0.1:3003";
const HTTPS_ORIGIN = "https://mikogym.example.test";

afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

const sha = (text: string) => createHash("sha256").update(text).digest();

// Real supabase-js: the authorize URL is built locally, no request leaves the machine.
const supabaseIdentity = createSupabaseGoogleIdentity({
  url: "http://127.0.0.1:55621",
  publishableKey: "pk-test",
  secretKey: "sk-test",
});

function handlerFor(
  options: {
    origin?: string;
    identity?: IdentityProvider;
    onVercel?: boolean;
    maxUnexpired?: number;
  } = {},
) {
  const origin = options.origin ?? HTTP_ORIGIN;
  return makeOidcStartHandler({
    identity: options.identity ?? makeFakeIdentityProvider(),
    flows: makePostgresFlowStore(sql, { maxUnexpired: options.maxUnexpired }),
    origin,
    onVercel: options.onVercel ?? false,
    session: (request) =>
      resolveSession({ store: sessions, origin, allowList }, request.headers.get("cookie")),
  });
}

const start = (
  handler: ReturnType<typeof handlerFor>,
  query = "mode=web",
  headers: Record<string, string> = {},
) => handler(new Request(`${HTTP_ORIGIN}/api/oidc/start?${query}`, { headers }));

const location = (response: Response) => response.headers.get("location") ?? "";
const count = async () =>
  (await sql<{ n: number }[]>`select count(*)::int as n from public.oidc_flows`)[0]!.n;

async function seedFlows(rows: Array<{ client: string; n: number; usedAgoSec?: number }>) {
  for (const { client, n } of rows) {
    await sql`
      insert into public.oidc_flows (state_hash, binding_hash, client_hash, mode, expires_at, created_at)
      select sha256(convert_to(${client} || i::text || ${randomBytes(4).toString("hex")}, 'UTF8')),
             sha256('b'::bytea), sha256(convert_to(${client}, 'UTF8')), 'web',
             now() + interval '10 minutes', now() - (i || ' milliseconds')::interval
      from generate_series(1, ${n}) i`;
  }
}

describe("RF-001 GET /api/oidc/start", () => {
  it("CA-008 answers 302 to the provider authorize URL with code_challenge and code_challenge_method S256 (case-insensitive)", async () => {
    const response = await start(handlerFor({ identity: supabaseIdentity }));
    expect(response.status).toBe(302);
    const url = new URL(location(response));
    expect(url.pathname).toBe("/auth/v1/authorize");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_challenge_method")?.toLowerCase()).toBe("s256");
  });

  it("CA-008 sets the flow cookie __Host-gymoidc with Path=/, Max-Age=600, HttpOnly, Secure, SameSite=Lax", async () => {
    const response = await start(handlerFor({ origin: HTTPS_ORIGIN, identity: supabaseIdentity }));
    const cookies = response.headers.getSetCookie();
    const flow = cookies.find((cookie) => cookie.startsWith("__Host-gymoidc="));
    expect(flow).toMatch(
      /^__Host-gymoidc=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/,
    );
    expect(cookies.some((cookie) => cookie.startsWith("__Host-gympkce="))).toBe(true);
  });

  it("CA-008 binds a fresh state per request (redirect_to carries it) and stores only hashes", async () => {
    const handler = handlerFor({ identity: supabaseIdentity });
    const states: string[] = [];
    const bindings: string[] = [];
    for (let i = 0; i < 2; i++) {
      const response = await start(handler);
      const redirectTo = new URL(location(response)).searchParams.get("redirect_to")!;
      const callback = new URL(redirectTo);
      expect(callback.origin + callback.pathname).toBe(`${HTTP_ORIGIN}/api/oidc/callback`);
      states.push(callback.searchParams.get("state")!);
      bindings.push(response.headers.getSetCookie()[0]!.split(";")[0]!.split("=")[1]!);
    }
    expect(states[0]).not.toBe(states[1]);
    expect(states[0]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await sql<{ state_hash: Buffer; binding_hash: Buffer; dump: string }[]>`
      select state_hash, binding_hash, f::text as dump from public.oidc_flows f order by created_at`;
    expect(rows.map((row) => row.state_hash.toString("hex"))).toEqual(
      states.map((state) => sha(state).toString("hex")),
    );
    expect(rows.map((row) => row.binding_hash.toString("hex"))).toEqual(
      bindings.map((binding) => sha(binding).toString("hex")),
    );
    for (const secret of [...states, ...bindings]) {
      for (const row of rows) expect(row.dump).not.toContain(secret);
    }
  });

  it("CA-008 sends no-store, no-cache and no-referrer headers", async () => {
    const response = await start(handlerFor());
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("CA-008 a request without a mode starts a web flow, as the SPA sends it (upstream routes.js:139)", async () => {
    const response = await handlerFor()(new Request(`${HTTP_ORIGIN}/api/oidc/start`));
    expect(response.status).toBe(302);
    expect(location(response)).not.toContain("oidc-error");
    expect(await count()).toBe(1);
    const [flow] = await sql<{ mode: string }[]>`select mode from public.oidc_flows`;
    expect(flow!.mode).toBe("web");
  });

  it("CA-009 answers 400 {error:'unknown mode'} for mode=app, link or junk", async () => {
    const handler = handlerFor();
    for (const query of ["mode=app", "mode=link", "mode=junk", "mode="]) {
      const response = await start(handler, query);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "unknown mode" });
    }
    expect(await count()).toBe(0);
  });

  it("RF-001 throttled start redirects with oidc-error=throttled", async () => {
    const handler = handlerFor();
    const headers = { "x-forwarded-for": "198.51.100.7" };
    for (let i = 0; i < 30; i++)
      expect((await start(handler, "mode=web", headers)).status).toBe(302);
    const refused = await start(handler, "mode=web", headers);
    expect(refused.status).toBe(302);
    expect(location(refused)).toBe(`${HTTP_ORIGIN}/?oidc-error=throttled#/`);
    expect(await count()).toBe(30);
  });

  it("CA-073 throttling address A does not throttle address B", async () => {
    const handler = handlerFor();
    for (let i = 0; i < 31; i++)
      await start(handler, "mode=web", { "x-forwarded-for": "198.51.100.7" });
    const other = await start(handler, "mode=web", { "x-forwarded-for": "198.51.100.8" });
    expect(location(other)).not.toContain("oidc-error");
  });

  it("CA-073 on Vercel the address is the first hop of x-vercel-forwarded-for; a client-forged x-forwarded-for or x-real-ip does not change the bucket; only the hash is stored", async () => {
    const handler = handlerFor({ onVercel: true });
    for (let i = 0; i < 30; i++) {
      await start(handler, "mode=web", {
        "x-vercel-forwarded-for": "203.0.113.5, 10.0.0.1",
        "x-forwarded-for": `198.51.100.${i}`,
        "x-real-ip": `198.51.101.${i}`,
      });
    }
    const forged = await start(handler, "mode=web", {
      "x-vercel-forwarded-for": "203.0.113.5",
      "x-forwarded-for": "198.51.100.200",
    });
    expect(location(forged)).toBe(`${HTTP_ORIGIN}/?oidc-error=throttled#/`);
    const rows = await sql<{ client_hash: Buffer; dump: string }[]>`
      select client_hash, f::text as dump from public.oidc_flows f`;
    expect(new Set(rows.map((row) => row.client_hash.toString("hex")))).toEqual(
      new Set([sha("203.0.113.5").toString("hex")]),
    );
    expect(rows.some((row) => row.dump.includes("203.0.113.5"))).toBe(false);
  });

  it("CA-088 two addresses in one /64 share a bucket; an IPv4-mapped address counts as its IPv4", async () => {
    const handler = handlerFor();
    for (let i = 0; i < 30; i++) {
      await start(handler, "mode=web", { "x-forwarded-for": `2001:db8:1:2:${i + 1}::9` });
    }
    const sameNet = await start(handler, "mode=web", { "x-forwarded-for": "2001:db8:1:2::ffff" });
    expect(location(sameNet)).toContain("oidc-error=throttled");
    const otherNet = await start(handler, "mode=web", { "x-forwarded-for": "2001:db8:1:3::1" });
    expect(location(otherNet)).not.toContain("oidc-error");

    for (let i = 0; i < 30; i++)
      await start(handler, "mode=web", { "x-forwarded-for": "192.0.2.9" });
    const mapped = await start(handler, "mode=web", { "x-forwarded-for": "::ffff:192.0.2.9" });
    expect(location(mapped)).toContain("oidc-error=throttled");
  });

  it("CA-073 a consumed flow still counts toward the per-address throttle within 60 s", async () => {
    const handler = handlerFor();
    const headers = { "x-forwarded-for": "198.51.100.7" };
    for (let i = 0; i < 30; i++) await start(handler, "mode=web", headers);
    await sql`update public.oidc_flows set used_at = now()`;
    expect(location(await start(handler, "mode=web", headers))).toContain("oidc-error=throttled");
  });

  it("CA-089 flooding from many /64s does not refuse a new start from a fresh address", async () => {
    const handler = handlerFor({ maxUnexpired: 20 });
    await seedFlows(Array.from({ length: 40 }, (_, i) => ({ client: `net${i}`, n: 1 })));
    const response = await start(handler, "mode=web", { "x-forwarded-for": "198.51.100.77" });
    expect(response.status).toBe(302);
    expect(location(response)).not.toContain("oidc-error");
    expect(await count()).toBeLessThanOrEqual(20);
  });

  it("CA-089 a start prunes expired flows and used flows older than 60 s and, above the ceiling, evicts only unused rows (heaviest client_hash bucket first, oldest first), never refusing", async () => {
    const handler = handlerFor({ maxUnexpired: 12 });
    await sql`
      insert into public.oidc_flows (state_hash, binding_hash, client_hash, mode, expires_at, created_at, used_at)
      values
        (sha256('expired'::bytea), sha256('b'::bytea), sha256('x'::bytea), 'web', now() - interval '1 second', now() - interval '11 minutes', null),
        (sha256('used-old'::bytea), sha256('b'::bytea), sha256('x'::bytea), 'web', now() + interval '5 minutes', now() - interval '2 minutes', now() - interval '90 seconds'),
        (sha256('used-young'::bytea), sha256('b'::bytea), sha256('x'::bytea), 'web', now() + interval '5 minutes', now() - interval '10 seconds', now() - interval '5 seconds')`;
    await seedFlows([
      { client: "heavy", n: 10 },
      { client: "mid", n: 3 },
      { client: "light", n: 1 },
    ]);
    const response = await start(handler, "mode=web", { "x-forwarded-for": "198.51.100.77" });
    expect(response.status).toBe(302);
    const left = await sql<{ label: string }[]>`
      select encode(client_hash, 'hex') as label from public.oidc_flows`;
    expect(left.length).toBeLessThanOrEqual(12);
    const exists = async (text: string) =>
      (
        await sql`select 1 from public.oidc_flows where state_hash = sha256(convert_to(${text}, 'UTF8'))`
      ).length === 1;
    expect(await exists("expired")).toBe(false);
    expect(await exists("used-old")).toBe(false);
    expect(await exists("used-young")).toBe(true);
    const bucket = async (client: string) =>
      (
        await sql<{ n: number }[]>`
          select count(*)::int as n from public.oidc_flows where client_hash = sha256(convert_to(${client}, 'UTF8'))`
      )[0]!.n;
    expect(await bucket("light")).toBe(1); // the lightest bucket is evicted last
    expect(await bucket("heavy")).toBeLessThan(10); // the heaviest bucket paid
  });

  it("CA-089 per-address counts below the ceiling are unaffected by pruning", async () => {
    const handler = handlerFor({ maxUnexpired: 100 });
    await seedFlows([
      { client: "a", n: 5 },
      { client: "b", n: 4 },
    ]);
    await start(handler, "mode=web", { "x-forwarded-for": "198.51.100.77" });
    expect(await count()).toBe(10);
  });

  it("CA-089 a 1-row address's in-flight flow survives a flood from many /64s", async () => {
    const handler = handlerFor({ maxUnexpired: 20 });
    await sql`
      insert into public.oidc_flows (state_hash, binding_hash, client_hash, mode, expires_at, created_at)
      values (sha256('victim'::bytea), sha256('b'::bytea), sha256('lonely'::bytea), 'web', now() + interval '5 minutes', now() - interval '5 minutes')`;
    await seedFlows(Array.from({ length: 5 }, (_, i) => ({ client: `flood${i}`, n: 8 })));
    await start(handler, "mode=web", { "x-forwarded-for": "198.51.100.77" });
    expect(await count()).toBeLessThanOrEqual(20);
    expect(
      (await sql`select 1 from public.oidc_flows where state_hash = sha256('victim'::bytea)`)
        .length,
    ).toBe(1);
  });

  it("RF-001 provider failure redirects with oidc-error=provider", async () => {
    const broken: IdentityProvider = {
      ...makeFakeIdentityProvider(),
      start: async () => {
        throw new Error("provider down");
      },
    };
    const response = await start(handlerFor({ identity: broken }));
    expect(response.status).toBe(302);
    expect(location(response)).toBe(`${HTTP_ORIGIN}/?oidc-error=provider#/`);
    expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith("gymoidc="))).toBe(
      false,
    );
  });

  it("RF-001 reauth without a session redirects to oidc-error=link-expired on settings/account and stores nothing", async () => {
    const response = await start(handlerFor(), "mode=reauth");
    expect(location(response)).toBe(`${HTTP_ORIGIN}/?oidc-error=link-expired#/settings/account`);
    expect(await count()).toBe(0);
  });

  it("RF-001 reauth with a session stores the profile on the flow and forwards prompt=select_account", async () => {
    const profileId = newProfileId();
    await sql`insert into public.profiles (id, name, name_key, google_sub) values (${profileId}, 'A', 'a', 'sub-a')`;
    const token = generateToken();
    await sessions.create({
      tokenHash: hashToken(token),
      profileId,
      admittedEmail: "ana@x.test",
      providerAuthAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    const response = await start(handlerFor({ identity: supabaseIdentity }), "mode=reauth", {
      cookie: `gymsid=${token}`,
    });
    expect(response.status).toBe(302);
    expect(new URL(location(response)).searchParams.get("prompt")).toBe("select_account");
    const [row] = await sql<
      { mode: string; profile_id: string }[]
    >`select mode, profile_id from public.oidc_flows`;
    expect(row).toEqual({ mode: "reauth", profile_id: profileId });
  });
});
