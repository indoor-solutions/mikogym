import { randomBytes } from "node:crypto";
import { parseAllowList } from "@mikogym/domain";
import { makePostgresStateRepository } from "@/modules/sync/adapters/postgres-state-repository";
import { makeDataHandlers } from "@/modules/sync/http/data";
import { stampPut } from "@/modules/sync/stamp";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { resolveSession } from "@/modules/session/application/resolve";
import { generateToken, hashToken } from "@/modules/session/session-token";
import type { Sql } from "./db";
import { newProfileId } from "./fixtures";

export const ORIGIN = "http://127.0.0.1:3003";

/** The data handlers over `db` (direct or pooled) with a mutable allow-list and a spy on the query text. */
export function dataHarness(db: Sql, owner: Sql = db) {
  const queries: string[] = [];
  const spy = new Proxy(db, {
    apply(target, thisArg, args: [TemplateStringsArray, ...unknown[]]) {
      if (Array.isArray(args[0])) queries.push(args[0].join("?"));
      return Reflect.apply(target as unknown as (...a: unknown[]) => unknown, thisArg, args);
    },
  }) as Sql;
  const store = makePostgresSessionStore(owner);
  const state = { allowList: parseAllowList("ana@x.test,beto@x.test") };
  const handlers = makeDataHandlers({
    repo: makePostgresStateRepository(spy),
    session: (request) =>
      resolveSession(
        { store, origin: ORIGIN, allowList: state.allowList },
        request.headers.get("cookie"),
      ),
    origin: ORIGIN,
    stampPut,
    newWid: () => randomBytes(8).toString("hex"),
  });

  async function profile(name = "Ana"): Promise<string> {
    const id = newProfileId();
    await owner`insert into public.profiles (id, name, name_key, google_sub) values (${id}, ${name}, ${`k-${id}`}, ${`s-${id}`})`;
    return id;
  }

  async function signIn(profileId: string, email = "ana@x.test", ttlMs = 60_000) {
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

  const headers = (token?: string, extra: Record<string, string> = {}) => ({
    ...(token ? { cookie: `gymsid=${token}` } : {}),
    ...extra,
  });
  const get = (path: string, token?: string) =>
    new Request(`${ORIGIN}${path}`, { headers: headers(token) });
  const put = (token: string | undefined, body: unknown, extra: Record<string, string> = {}) =>
    new Request(`${ORIGIN}/api/data`, {
      method: "PUT",
      headers: headers(token, { "content-type": "application/json", ...extra }),
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  /** Seeds a stored document exactly as a write would (text + rev + wid columns). */
  async function seedState(profileId: string, doc: Record<string, unknown>) {
    await owner`
      insert into public.profile_state (profile_id, state, rev, wid)
      values (${profileId}, ${JSON.stringify(doc)}, ${Number(doc._rev) || 0}, ${(doc._wid as string) ?? null})
      on conflict (profile_id) do update set state = excluded.state, rev = excluded.rev, wid = excluded.wid`;
  }

  async function snapshot(profileId: string) {
    return owner<{ state: string; rev: number; wid: string | null; updated_at: string }[]>`
      select state, rev, wid, updated_at::text from public.profile_state where profile_id = ${profileId}`;
  }

  return { handlers, queries, state, profile, signIn, get, put, seedState, snapshot };
}
