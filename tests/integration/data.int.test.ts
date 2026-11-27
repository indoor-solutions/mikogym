import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { connect, truncateAll } from "./support/db";
import { dataHarness } from "./support/data-harness";

const sql = connect();
const h = dataHarness(sql);
const { handlers: api } = h;

afterAll(() => sql.end());
beforeEach(async () => {
  await truncateAll(sql);
  h.state.allowList = parseAllowList("ana@x.test,beto@x.test");
  h.queries.length = 0;
});

const NOT_SIGNED_IN = { error: "not signed in" };

async function user(name = "Ana") {
  const id = await h.profile(name);
  const token = await h.signIn(id);
  return { id, token };
}

describe("RF-005 GET /api/data", () => {
  it("CA-027 a new profile gets {state:null, rev:0}", async () => {
    const { token } = await user();
    const response = await api.get(h.get("/api/data", token));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ state: null, rev: 0 });
  });

  it("CA-040 a stored state with _unstamped and _prior is served without them", async () => {
    const { id, token } = await user();
    await h.seedState(id, {
      workouts: [],
      _rev: 3,
      _wid: "w1",
      _unstamped: { a: 1 },
      _prior: { b: 2 },
    });
    const body = (await (await api.get(h.get("/api/data", token))).json()) as {
      state: Record<string, unknown>;
      rev: number;
    };
    expect(body.rev).toBe(3);
    expect(body.state).not.toHaveProperty("_unstamped");
    expect(body.state).not.toHaveProperty("_prior");
    expect(body.state._wid).toBe("w1");
  });

  it("RF-005 GET returns the stored document byte-identical (key order preserved)", async () => {
    const { id, token } = await user();
    const text =
      '{"zeta":1,"alpha":{"b":2,"a":1},"10":"ten","2":"two","workouts":[],"_rev":2,"_wid":"w2"}';
    await h.seedState(id, JSON.parse(text));
    await sql`update public.profile_state set state = ${text} where profile_id = ${id}`;
    const raw = await (await api.get(h.get("/api/data", token))).text();
    expect(raw).toBe(`{"state":${text},"rev":2}`);
  });

  it("RF-005 a state containing \\u0000 in a string stores and reads back", async () => {
    const { token } = await user();
    const put = await api.put(h.put(token, { state: { workouts: [], note: "a\u0000b" } }));
    expect(put.status).toBe(200);
    const body = (await (await api.get(h.get("/api/data", token))).json()) as {
      state: { note: string };
    };
    expect(body.state.note).toBe("a\u0000b");
  });

  it("RF-005 an unreadable stored state answers 503 state unreadable", async () => {
    const { id, token } = await user();
    for (const text of ["not json", "[1,2]", "42"]) {
      await sql`insert into public.profile_state (profile_id, state) values (${id}, ${text})
                on conflict (profile_id) do update set state = excluded.state`;
      const response = await api.get(h.get("/api/data", token));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "state unreadable" });
    }
  });
});

describe("RF-005 GET /api/data/rev", () => {
  it("RF-005 answers {rev, wid} and omits wid when the document has none", async () => {
    const { id, token } = await user();
    expect(await (await api.rev(h.get("/api/data/rev", token))).json()).toEqual({ rev: 0 });
    await h.seedState(id, { workouts: [], _rev: 7 });
    expect(await (await api.rev(h.get("/api/data/rev", token))).json()).toEqual({ rev: 7 });
    await h.seedState(id, { workouts: [], _rev: 8, _wid: "abc" });
    expect(await (await api.rev(h.get("/api/data/rev", token))).json()).toEqual({
      rev: 8,
      wid: "abc",
    });
  });

  it("RF-005 /api/data/rev never selects state (the repository query text selects only rev, wid)", async () => {
    const { token } = await user();
    h.queries.length = 0;
    await api.rev(h.get("/api/data/rev", token));
    const repoQueries = h.queries.filter((query) => /profile_state/.test(query));
    expect(repoQueries).toHaveLength(1);
    const columns = /select\s+(.*?)\s+from/is.exec(repoQueries[0]!)?.[1]?.replace(/\s+/g, " ");
    expect(columns).toBe("rev, wid");
  });

  it("RF-005 /api/data/rev never selects state: a 3,900,000-byte stored state whose rev poll answers in under 1 KB", async () => {
    const { id, token } = await user();
    await h.seedState(id, { workouts: [], note: "x".repeat(3_900_000), _rev: 5, _wid: "big" });
    const text = await (await api.rev(h.get("/api/data/rev", token))).text();
    expect(text.length).toBeLessThan(1024);
    expect(JSON.parse(text)).toEqual({ rev: 5, wid: "big" });
  });

  it("CA-041 after every write wid equals the _wid of the stored text (first write, update, put-back write, and a document without _wid stores null)", async () => {
    const { id, token } = await user();
    const check = async () => {
      const [row] = await h.snapshot(id);
      const doc = JSON.parse(row!.state) as { _wid?: string; _rev: number };
      expect(row!.wid).toBe(doc._wid ?? null);
      expect(row!.rev).toBe(doc._rev);
      return row!;
    };
    await api.put(h.put(token, { state: { workouts: [] } }));
    const first = await check();
    await api.put(h.put(token, { state: { workouts: [] }, baseRev: first.rev }));
    const second = await check();
    expect(second.wid).not.toBe(first.wid);
    // put-back write: a field the writer never saw is restored, which stores _rev cur+2
    await h.seedState(id, { workouts: [], futureField: "kept", _rev: 4, _wid: "aaaaaaaaaaaaaaaa" });
    await api.put(h.put(token, { state: { workouts: [] }, baseRev: 4 }));
    const putBack = await check();
    expect(putBack.rev).toBe(6);
    // a stored document that has no _wid stores wid null
    await h.seedState(id, { workouts: [], _rev: 9 });
    const [bare] = await h.snapshot(id);
    expect(bare!.wid).toBeNull();
    expect(JSON.parse(bare!.state)._wid).toBeUndefined();
  });
});

describe("RF-005 auth", () => {
  it("CA-028 GET /api/data, GET /api/data/rev and PUT /api/data answer 401 without a session", async () => {
    for (const response of [
      await api.get(h.get("/api/data")),
      await api.rev(h.get("/api/data/rev")),
      await api.put(h.put(undefined, { state: { workouts: [] } })),
    ]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(NOT_SIGNED_IN);
    }
    expect((await sql`select 1 from public.profile_state`).length).toBe(0);
  });

  it("CA-011 revoked and expired cookies answer 401 {error:'not signed in'} on /api/data", async () => {
    const id = await h.profile();
    const revoked = await h.signIn(id);
    const expired = await h.signIn(id, "ana@x.test", -1000);
    await sql`update public.app_sessions set revoked_at = now() where token_hash = sha256(convert_to(${revoked}, 'UTF8'))`;
    for (const token of [revoked, expired]) {
      const response = await api.get(h.get("/api/data", token));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(NOT_SIGNED_IN);
    }
  });

  it("CA-012 a cookie whose profile was deleted answers 401 {error:'not signed in'} on /api/data", async () => {
    const { id, token } = await user();
    await sql`delete from public.profiles where id = ${id}`;
    const response = await api.get(h.get("/api/data", token));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
  });

  it("CA-071 a removed e-mail answers 401 on /api/data and /api/data/rev", async () => {
    const { token } = await user();
    h.state.allowList = parseAllowList("beto@x.test");
    expect((await api.get(h.get("/api/data", token))).status).toBe(401);
    expect((await api.rev(h.get("/api/data/rev", token))).status).toBe(401);
  });
});

describe("RF-005 PUT /api/data", () => {
  it("CA-029 a valid state without baseRev answers 200 {ok:true, ts, rev:1, wid} and GET returns it with rev 1", async () => {
    const { token } = await user();
    const response = await api.put(h.put(token, { state: { workouts: [], _ts: 1234 } }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; ts: number; rev: number; wid: string };
    expect(body).toMatchObject({ ok: true, ts: 1234, rev: 1 });
    expect(body.wid).toMatch(/^[0-9a-f]{16}$/);
    const read = (await (await api.get(h.get("/api/data", token))).json()) as {
      state: { _wid: string };
      rev: number;
    };
    expect(read.rev).toBe(1);
    expect(read.state._wid).toBe(body.wid);
  });

  it("CA-030 baseRev equal to current advances rev by 1 and changes _wid", async () => {
    const { id, token } = await user();
    const first = (await (await api.put(h.put(token, { state: { workouts: [] } }))).json()) as {
      wid: string;
    };
    const second = await api.put(h.put(token, { state: { workouts: [] }, baseRev: 1 }));
    expect(second.status).toBe(200);
    const body = (await second.json()) as { rev: number; wid: string };
    expect(body.rev).toBe(2);
    expect(body.wid).not.toBe(first.wid);
    expect((await h.snapshot(id))[0]!.rev).toBe(2);
  });

  it("CA-031 baseRev different answers 409 {error:'conflict', rev, state} with the current state and the row is identical (state, rev, _wid, updated_at)", async () => {
    const { id, token } = await user();
    await api.put(h.put(token, { state: { workouts: [{ d: "2026-01-01" }] } }));
    const before = await h.snapshot(id);
    const response = await api.put(h.put(token, { state: { workouts: [] }, baseRev: 0 }));
    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      error: string;
      rev: number;
      state: { workouts: unknown[] };
    };
    expect(body.error).toBe("conflict");
    expect(body.rev).toBe(1);
    expect(body.state.workouts).toHaveLength(1);
    expect(await h.snapshot(id)).toEqual(before);
  });

  it("CA-032 correct baseRev with a different baseWid answers 409 and the row is identical", async () => {
    const { id, token } = await user();
    await api.put(h.put(token, { state: { workouts: [] } }));
    const before = await h.snapshot(id);
    const response = await api.put(
      h.put(token, { state: { workouts: [] }, baseRev: 1, baseWid: "not-the-stored-wid" }),
    );
    expect(response.status).toBe(409);
    expect(await h.snapshot(id)).toEqual(before);
  });

  it("CA-034 state {} answers 400 state required and the row is identical", async () => {
    const { id, token } = await user();
    await api.put(h.put(token, { state: { workouts: [] } }));
    const before = await h.snapshot(id);
    for (const state of [{}, { _rev: 5 }, { _ts: 1 }]) {
      const response = await api.put(h.put(token, { state }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "state required" });
    }
    expect((await api.put(h.put(token, {}))).status).toBe(400);
    expect(await h.snapshot(id)).toEqual(before);
  });

  it("CA-035 workouts or routines that are not a list answer 400 invalid state; CA-036 non-object entries are dropped", async () => {
    const { id, token } = await user();
    const bad = await api.put(h.put(token, { state: { workouts: "nope" } }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid state" });
    expect((await h.snapshot(id)).length).toBe(0);
    const ok = await api.put(
      h.put(token, { state: { workouts: [1, { d: "x" }, null, "s"], routines: [] } }),
    );
    expect(ok.status).toBe(200);
    const read = (await (await api.get(h.get("/api/data", token))).json()) as {
      state: { workouts: unknown[] };
    };
    expect(read.state.workouts).toEqual([{ d: "x" }]);
  });

  it("CA-037 active is not stored", async () => {
    const { id, token } = await user();
    await api.put(h.put(token, { state: { workouts: [], active: { id: "w" } } }));
    expect(JSON.parse((await h.snapshot(id))[0]!.state)).not.toHaveProperty("active");
  });

  it("CA-038 stored newer resetAt/resetIds survive a write", async () => {
    const { id, token } = await user();
    await h.seedState(id, { workouts: [], resetAt: 200, resetIds: { a: 1 }, _rev: 3, _wid: "w1" });
    await api.put(
      h.put(token, {
        state: { workouts: [], resetAt: 100, resetIds: { b: 2 } },
        baseRev: 3,
        stamped: true,
      }),
    );
    const doc = JSON.parse((await h.snapshot(id))[0]!.state);
    expect(doc).toMatchObject({ resetAt: 200, resetIds: { a: 1 }, _rev: 4 });
  });

  it("CA-039 _wids keeps 50 after 55 writes", async () => {
    const { id, token } = await user();
    for (let i = 0; i < 55; i++) {
      const response = await api.put(
        h.put(
          token,
          i === 0
            ? { state: { workouts: [] } }
            : { state: { workouts: [] }, baseRev: i, stamped: true },
        ),
      );
      expect(response.status).toBe(200);
    }
    const doc = JSON.parse((await h.snapshot(id))[0]!.state) as { _wids: string[]; _rev: number };
    expect(doc._rev).toBe(55);
    expect(doc._wids).toHaveLength(50);
  });

  it("CA-041 stored _rev is cur+2 after a put-back, response rev cur+1, GET /api/data/rev reports cur+2", async () => {
    const { id, token } = await user();
    await h.seedState(id, { workouts: [], futureField: "kept", _rev: 4, _wid: "aaaaaaaaaaaaaaaa" });
    const response = await api.put(h.put(token, { state: { workouts: [] }, baseRev: 4 }));
    expect(response.status).toBe(200);
    expect(((await response.json()) as { rev: number }).rev).toBe(5);
    const doc = JSON.parse((await h.snapshot(id))[0]!.state);
    expect(doc._rev).toBe(6);
    expect(doc.futureField).toBe("kept");
    expect(await (await api.rev(h.get("/api/data/rev", token))).json()).toMatchObject({ rev: 6 });
  });

  it("CA-069 an oversized body answers 413 and the row is identical", async () => {
    const { id, token } = await user();
    await api.put(h.put(token, { state: { workouts: [] } }));
    const before = await h.snapshot(id);
    const response = await api.put(
      h.put(token, JSON.stringify({ state: { workouts: [], note: "x".repeat(4_100_000) } })),
    );
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "body too large" });
    expect(await h.snapshot(id)).toEqual(before);
  });

  it("RNF-002 a 3,900,000-byte state round-trips PUT/GET", async () => {
    const { token } = await user();
    const note = "n".repeat(3_899_900);
    const put = await api.put(h.put(token, { state: { workouts: [], note } }));
    expect(put.status).toBe(200);
    const read = await api.get(h.get("/api/data", token));
    expect(read.status).toBe(200);
    const body = (await read.json()) as { state: { note: string }; rev: number };
    expect(body.state.note).toBe(note);
    expect(body.rev).toBe(1);
  });

  it("RNF-002 a write whose stored form (after put-back/merge) exceeds the cap answers 413 and the row is identical", async () => {
    const { id, token } = await user();
    // CA-072: the stored document keeps a 3,000,000-byte field the writer does not know; the put-back adds it to a
    // 1,500,000-byte request, so the stored form crosses 4,000,000 bytes although the request body did not.
    await h.seedState(id, {
      workouts: [],
      futureField: "f".repeat(3_000_000),
      _rev: 4,
      _wid: "aaaaaaaaaaaaaaaa",
    });
    const before = await h.snapshot(id);
    const response = await api.put(
      h.put(token, { state: { workouts: [], note: "n".repeat(1_500_000) }, baseRev: 4 }),
    );
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "body too large" });
    expect(await h.snapshot(id)).toEqual(before);
  });

  it("CA-063 a cross-site PUT answers 403 and the row is identical", async () => {
    const { id, token } = await user();
    await api.put(h.put(token, { state: { workouts: [] } }));
    const before = await h.snapshot(id);
    const response = await api.put(
      h.put(
        token,
        { state: { workouts: [{ d: "x" }] }, baseRev: 1 },
        { "sec-fetch-site": "cross-site" },
      ),
    );
    expect(response.status).toBe(403);
    expect(await h.snapshot(id)).toEqual(before);
  });

  it("RF-005 isolation: profile A can never read or write profile B's state", async () => {
    const a = await user("Ana");
    const bId = await h.profile("Beto");
    const bToken = await h.signIn(bId, "beto@x.test");
    await api.put(h.put(bToken, { state: { workouts: [{ d: "b-secret" }] } }));
    const bBefore = await h.snapshot(bId);

    expect(await (await api.get(h.get("/api/data", a.token))).json()).toEqual({
      state: null,
      rev: 0,
    });
    expect(await (await api.rev(h.get("/api/data/rev", a.token))).json()).toEqual({ rev: 0 });
    await api.put(h.put(a.token, { state: { workouts: [{ d: "a" }] } }));
    expect(await h.snapshot(bId)).toEqual(bBefore);
    const aRead = (await (await api.get(h.get("/api/data", a.token))).json()) as {
      state: { workouts: Array<{ d: string }> };
    };
    expect(aRead.state.workouts).toEqual([{ d: "a" }]);
  });
});
