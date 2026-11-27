import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makePostgresProfileDirectory } from "@/modules/auth/adapters/postgres-profile-directory";
import { makeMeHandler } from "@/modules/auth/http/me";
import { makeConfigHandler } from "@/modules/config/http/config";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { makeLogoutAllHandler, makeLogoutHandler } from "@/modules/session/http/logout";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { makePostgresStateRepository } from "@/modules/sync/adapters/postgres-state-repository";
import { makeDataHandlers } from "@/modules/sync/http/data";
import { stampPut } from "@/modules/sync/stamp";
import { connect, integrationEnv, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const ORIGIN = "http://127.0.0.1:3003";
const live = connect();

/** A port nothing listens on: bind an ephemeral one, then release it. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const dead: Sql = postgres(
  `postgresql://postgres:postgres@127.0.0.1:${await closedPort()}/postgres`,
  { max: 1, connect_timeout: 3, onnotice: () => {} },
);
afterAll(async () => {
  await dead.end({ timeout: 1 });
  await live.end();
});
beforeEach(() => truncateAll(live));

const liveStore = makePostgresSessionStore(live);
const deadStore = makePostgresSessionStore(dead);
const allowList = parseAllowList("ana@x.test");
const sessionOn = (store: ReturnType<typeof makePostgresSessionStore>) => (request: Request) =>
  resolveSession({ store, origin: ORIGIN, allowList }, request.headers.get("cookie"));
const deadSession = sessionOn(deadStore);
const liveSession = sessionOn(liveStore);

async function signedInOnLive() {
  const profileId = newProfileId();
  await live`insert into public.profiles (id, name, name_key, google_sub) values (${profileId}, 'Ana', ${`k-${profileId}`}, ${`s-${profileId}`})`;
  const token = generateToken();
  await liveStore.create({
    tokenHash: hashToken(token),
    profileId,
    admittedEmail: "ana@x.test",
    providerAuthAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  });
  return { profileId, token };
}

const req = (path: string, token: string, init: RequestInit = {}) =>
  new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { cookie: `gymsid=${token}`, ...(init.headers as Record<string, string>) },
  });
const post = (path: string, token: string) =>
  req(path, token, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: "{}",
  });

async function expect503(response: Response) {
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "service unavailable" });
}

const dataWith = (repoSql: Sql, session = liveSession) =>
  makeDataHandlers({
    repo: makePostgresStateRepository(repoSql),
    session,
    origin: ORIGIN,
    stampPut,
    newWid: () => randomBytes(8).toString("hex"),
  });

describe("RF-005 / RF-002 database outage (integration)", () => {
  it("CA-082 GET /api/config answers 503 when a backend is killed mid-query (pg_terminate_backend, driver CONNECTION_CLOSED)", async () => {
    const real: Sql = postgres(process.env.DATABASE_URL as string, {
      max: 1,
      onnotice: () => {},
    });
    // Every query the handler issues makes the server terminate this very backend. postgres.js never delivers that FATAL
    // (it waits for a ReadyForQuery that does not come): the query rejects with CONNECTION_CLOSED, a DRIVER_CODES path.
    const killer = new Proxy(real, {
      apply: () => real`select pg_terminate_backend(pg_backend_pid())`,
    }) as Sql;
    try {
      const handler = makeConfigHandler({ session: sessionOn(makePostgresSessionStore(killer)) });
      await expect503(await handler(req("/api/config", generateToken())));
    } finally {
      await real.end({ timeout: 1 });
    }
  });

  it("CA-082 GET /api/config answers 503, never signed_in:false, when the session lookup cannot reach the database", async () => {
    const handler = makeConfigHandler({ session: deadSession });
    await expect503(await handler(req("/api/config", generateToken())));
  });

  it("CA-082 GET /api/me answers 503, never 401, when the session lookup cannot reach the database", async () => {
    const handler = makeMeHandler({
      session: deadSession,
      profiles: makePostgresProfileDirectory(dead),
    });
    await expect503(await handler(req("/api/me", generateToken())));
  });

  it("CA-082 GET /api/me answers 503 when the profile read cannot reach the database", async () => {
    const { token } = await signedInOnLive();
    const handler = makeMeHandler({
      session: liveSession,
      profiles: makePostgresProfileDirectory(dead),
    });
    await expect503(await handler(req("/api/me", token)));
  });

  it("CA-082 GET /api/data answers 503 when the session lookup cannot reach the database", async () => {
    await expect503(await dataWith(live, deadSession).get(req("/api/data", generateToken())));
  });

  it("CA-082 GET /api/data answers 503 when the state read cannot reach the database", async () => {
    const { token } = await signedInOnLive();
    await expect503(await dataWith(dead).get(req("/api/data", token)));
  });

  it("CA-082 GET /api/data/rev answers 503 when the rev read cannot reach the database", async () => {
    const { token } = await signedInOnLive();
    await expect503(await dataWith(dead).rev(req("/api/data/rev", token)));
  });

  it("CA-082 GET /api/data/rev answers 503 when the session lookup cannot reach the database", async () => {
    await expect503(await dataWith(live, deadSession).rev(req("/api/data/rev", generateToken())));
  });

  it("CA-082 PUT /api/data answers 503 and the stored row is identical when the transaction cannot reach the database", async () => {
    const { profileId, token } = await signedInOnLive();
    await live`insert into public.profile_state (profile_id, state, rev, wid) values (${profileId}, ${'{"workouts":[],"_rev":3,"_wid":"w3"}'}, 3, 'w3')`;
    const rowOf = () =>
      live`select state, rev, wid, updated_at::text from public.profile_state where profile_id = ${profileId}`;
    const before = await rowOf();
    const response = await dataWith(dead).put(
      req("/api/data", token, {
        method: "PUT",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ state: { workouts: [{ id: "a" }], routines: [] }, baseRev: 3 }),
      }),
    );
    await expect503(response);
    expect(await rowOf()).toEqual(before);
  });

  it("CA-082 PUT /api/data answers 503 and writes nothing when the session lookup cannot reach the database", async () => {
    const { profileId } = await signedInOnLive();
    const response = await dataWith(live, deadSession).put(
      req("/api/data", generateToken(), {
        method: "PUT",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ state: { workouts: [{ id: "a" }], routines: [] } }),
      }),
    );
    await expect503(response);
    expect(
      await live`select 1 from public.profile_state where profile_id = ${profileId}`,
    ).toHaveLength(0);
  });

  it("CA-082 POST /api/logout answers 503 when the revoke cannot reach the database", async () => {
    const handler = makeLogoutHandler({ store: deadStore, origin: ORIGIN });
    await expect503(await handler(post("/api/logout", generateToken())));
  });

  it("CA-082 POST /api/logout/all answers 503, never 401, when the session lookup cannot reach the database", async () => {
    const handler = makeLogoutAllHandler({
      store: deadStore,
      session: deadSession,
      origin: ORIGIN,
    });
    await expect503(await handler(post("/api/logout/all", generateToken())));
  });

  it("CA-082 POST /api/logout/all answers 503 and revokes nothing when the revoke cannot reach the database", async () => {
    const { token } = await signedInOnLive();
    const handler = makeLogoutAllHandler({
      store: deadStore,
      session: liveSession,
      origin: ORIGIN,
    });
    await expect503(await handler(post("/api/logout/all", token)));
    expect(await live`select 1 from public.app_sessions where revoked_at is null`).toHaveLength(1);
  });
});

describe("RF-005 / RF-002 server-sent startup FATAL (integration)", () => {
  const role = `mikogym_it_nologin_${randomBytes(6).toString("hex")}`;
  const password = randomBytes(16).toString("hex");
  let rejected: Sql;

  beforeAll(async () => {
    // `connection limit 0` makes the server answer the startup packet with a real FATAL 53300 ErrorResponse.
    await live.unsafe(`create role "${role}" login password '${password}' connection limit 0`);
    const url = new URL(integrationEnv().databaseUrl);
    url.username = role;
    url.password = password;
    rejected = postgres(url.toString(), { max: 1, prepare: false, onnotice: () => {} });
  });
  afterAll(async () => {
    await rejected?.end({ timeout: 1 });
    await live.unsafe(`drop role if exists "${role}"`);
  });

  it("CA-082 the server rejecting the connection with a real FATAL 53300 is a server error carrying severity and SQLSTATE", async () => {
    const error = await rejected`select 1`.then(
      () => null,
      (caught: unknown) => caught as { code?: string; severity?: string },
    );
    expect(error?.code).toBe("53300");
    expect(typeof error?.severity).toBe("string");
  });

  it("CA-082 GET /api/config answers 503 when the server refuses the connection with FATAL 53300 (shape path, not a driver code)", async () => {
    const handler = makeConfigHandler({ session: sessionOn(makePostgresSessionStore(rejected)) });
    await expect503(await handler(req("/api/config", generateToken())));
  });

  it("CA-082 GET /api/data/rev answers 503 when the server refuses the connection with FATAL 53300", async () => {
    await expect503(
      await dataWith(live, sessionOn(makePostgresSessionStore(rejected))).rev(
        req("/api/data/rev", generateToken()),
      ),
    );
  });
});
