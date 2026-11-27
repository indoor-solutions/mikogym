import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makePostgresSessionStore } from "@/modules/session/adapters/postgres-session-store";
import { generateToken, hashToken } from "@/modules/session/session-token";
import { connect, truncateAll } from "./support/db";
import { newProfileId } from "./support/fixtures";

const sql = connect();
const store = makePostgresSessionStore(sql);
const list = parseAllowList("ana@x.test,beto@x.test");

afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

async function profile(): Promise<string> {
  const id = newProfileId();
  await sql`insert into public.profiles (id, name, name_key, google_sub) values (${id}, 'P', ${`k-${id}`}, ${`s-${id}`})`;
  return id;
}

async function session(profileId: string, email = "ana@x.test", ttlMs = 60_000) {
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

const revokedAt = async (token: string) => {
  const [row] = await sql<{ revoked_at: Date | null }[]>`
    select revoked_at from public.app_sessions where token_hash = ${hashToken(token)}`;
  return row!.revoked_at;
};

describe("RF-002 session store (integration)", () => {
  it("CA-010 stores only the 32-byte SHA-256 of the token, never the token", async () => {
    const id = await profile();
    const token = await session(id);
    const rows = await sql<{ n: number; dump: string }[]>`
      select octet_length(token_hash) as n, s::text as dump from public.app_sessions s`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.n).toBe(32);
    expect(rows[0]!.dump).not.toContain(token);
    expect((await store.resolve(hashToken(token), list))?.profileId).toBe(id);
  });

  it("CA-011 a revoked or expired session resolves to null", async () => {
    const id = await profile();
    const revoked = await session(id);
    const expired = await session(id, "ana@x.test", -1000);
    await store.revoke(hashToken(revoked));
    expect(await store.resolve(hashToken(revoked), list)).toBeNull();
    expect(await store.resolve(hashToken(expired), list)).toBeNull();
  });

  it("CA-012 a session whose profile was deleted resolves to null", async () => {
    const id = await profile();
    const token = await session(id);
    await sql`delete from public.profiles where id = ${id}`;
    expect(await store.resolve(hashToken(token), list)).toBeNull();
  });

  it("RF-002 resolve reads the store on every call (no cache)", async () => {
    const id = await profile();
    const token = await session(id);
    expect(await store.resolve(hashToken(token), list)).not.toBeNull();
    await sql`update public.app_sessions set revoked_at = now()`;
    expect(await store.resolve(hashToken(token), list)).toBeNull();
  });

  it("CA-071 resolve returns null when admitted_email is no longer in the current allow-list (list passed per call)", async () => {
    const id = await profile();
    const token = await session(id, "ana@x.test");
    expect(await store.resolve(hashToken(token), parseAllowList("beto@x.test"))).toBeNull();
  });

  it("CA-071 resolve matches admitted_email case-insensitively against the list", async () => {
    const id = await profile();
    const token = await session(id, "Ana@X.Test");
    expect((await store.resolve(hashToken(token), list))?.profileId).toBe(id);
  });

  it("CA-090 re-adding a removed email does not revive a session that was refused (resolve returned null once, revoked_at is set, a later resolve with the e-mail listed again still returns null)", async () => {
    const id = await profile();
    const token = await session(id, "ana@x.test");
    expect(await store.resolve(hashToken(token), parseAllowList("beto@x.test"))).toBeNull();
    expect(await revokedAt(token)).not.toBeNull();
    expect(await store.resolve(hashToken(token), list)).toBeNull();
  });

  it("CA-090 a session of the same profile admitted under another still-listed e-mail survives the revocation", async () => {
    const id = await profile();
    const removed = await session(id, "ana@x.test");
    const kept = await session(id, "beto@x.test");
    expect(await store.resolve(hashToken(removed), parseAllowList("beto@x.test"))).toBeNull();
    expect(await revokedAt(kept)).toBeNull();
    expect((await store.resolve(hashToken(kept), parseAllowList("beto@x.test")))?.profileId).toBe(
      id,
    );
  });

  it("CA-090 a never-resolved session of a removed e-mail is revoked when any other profile's session is refused", async () => {
    const a = await profile();
    const b = await profile();
    const refused = await session(a, "ana@x.test");
    const neverResolved = await session(b, "ana@x.test");
    const stillListed = await session(b, "beto@x.test");
    const onlyBeto = parseAllowList("beto@x.test");
    expect(await store.resolve(hashToken(refused), onlyBeto)).toBeNull();
    expect(await revokedAt(neverResolved)).not.toBeNull();
    expect(await revokedAt(stillListed)).toBeNull();
    // Re-adding the e-mail does not revive the swept session.
    expect(await store.resolve(hashToken(neverResolved), list)).toBeNull();
  });

  it("CA-090 an empty allow-list refuses the session (fail closed) but revokes no other session", async () => {
    const a = await profile();
    const b = await profile();
    const asked = await session(a, "ana@x.test");
    const other = await session(b, "beto@x.test");
    expect(await store.resolve(hashToken(asked), parseAllowList(""))).toBeNull();
    expect(await revokedAt(asked)).toBeNull();
    expect(await revokedAt(other)).toBeNull();
    // Once the list is back, both sessions are still alive.
    expect((await store.resolve(hashToken(other), list))?.profileId).toBe(b);
    expect((await store.resolve(hashToken(asked), list))?.profileId).toBe(a);
  });

  it("RF-002 revokeAllForProfile never touches another profile's sessions", async () => {
    const a = await profile();
    const b = await profile();
    const mine = await session(a);
    const other = await session(b);
    await store.revokeAllForProfile(a);
    expect(await store.resolve(hashToken(mine), list)).toBeNull();
    expect((await store.resolve(hashToken(other), list))?.profileId).toBe(b);
  });
});
