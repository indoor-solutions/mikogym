import { createServer } from "node:net";
import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makePasskeysHandler } from "@/modules/account/http/passkeys";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const ORIGIN = "http://127.0.0.1:3003";
const store = makePostgresSessionStore(sql);
const allowList = parseAllowList("ana@x.test");

afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

const sessionOn = (target: typeof store) => (request: Request) =>
  resolveSession({ store: target, origin: ORIGIN, allowList }, request.headers.get("cookie"));
const handler = makePasskeysHandler({ session: sessionOn(store) });

async function signedIn(options: { ttlMs?: number } = {}): Promise<string> {
  const profileId = newProfileId();
  await sql`insert into public.profiles (id, name, name_key, google_sub) values (${profileId}, 'Ana', ${`k-${profileId}`}, ${`s-${profileId}`})`;
  const token = generateToken();
  await store.create({
    tokenHash: hashToken(token),
    profileId,
    admittedEmail: "ana@x.test",
    providerAuthAt: new Date(),
    expiresAt: new Date(Date.now() + (options.ttlMs ?? 60_000)),
  });
  return token;
}

const get = (token?: string) =>
  new Request(`${ORIGIN}/api/account/passkeys`, {
    headers: token ? { cookie: `gymsid=${token}` } : {},
  });

describe("RF-007 GET /api/account/passkeys", () => {
  it("CA-048 with a session answers 200 {passkeys:[], password:false, lastWayIn:true}", async () => {
    const response = await handler(get(await signedIn()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ passkeys: [], password: false, lastWayIn: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("CA-049 without a session answers 401", async () => {
    const response = await handler(get());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "not signed in" });
  });

  it("CA-049 a revoked, expired or unknown session answers 401", async () => {
    const revoked = await signedIn();
    await store.revoke(hashToken(revoked));
    const expired = await signedIn({ ttlMs: 60_000 });
    await sql`update public.app_sessions set expires_at = now() - interval '1 second' where token_hash = ${hashToken(expired)}`;
    for (const token of [revoked, expired, generateToken()]) {
      expect((await handler(get(token))).status).toBe(401);
    }
  });

  it("CA-082 a database outage answers 503, never 401", async () => {
    const token = await signedIn();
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
      const down = makePasskeysHandler({ session: sessionOn(makePostgresSessionStore(dead)) });
      const response = await down(get(token));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "service unavailable" });
    } finally {
      await dead.end({ timeout: 1 });
    }
  });
});
