import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connect, connectPooled, truncateAll, type Sql } from "./support/db";
import { withProfileLockHeld } from "./support/concurrency";
import { dataHarness } from "./support/data-harness";

const sql = connect();
afterAll(() => sql.end());
beforeEach(() => truncateAll(sql));

/** Two PUTs with the same baseRev, both queued behind a held profile lock, then released together. */
async function lockHeldRace(db: Sql, baseRev: number | undefined, seed?: Record<string, unknown>) {
  const h = dataHarness(db, sql);
  const id = await h.profile();
  const token = await h.signIn(id);
  if (seed) await h.seedState(id, seed);
  const body = (marker: string) => ({
    state: { workouts: [{ d: marker }] },
    ...(baseRev === undefined ? {} : { baseRev }),
  });
  const responses = await withProfileLockHeld(
    sql,
    id,
    async () => {},
    ["first", "second"].map((marker) => () => h.handlers.put(h.put(token, body(marker)))),
  );
  const statuses = responses.map((response) => response.status).sort();
  return { h, id, token, responses, statuses };
}

const winner = async (h: ReturnType<typeof dataHarness>, token: string) =>
  (
    (await (await h.handlers.get(h.get("/api/data", token))).json()) as {
      state: { workouts: Array<{ d: string }> };
    }
  ).state.workouts[0]!.d;

describe("RF-005 PUT /api/data concurrency", () => {
  it("CA-033 two concurrent PUTs on the same baseRev: exactly one 200, one 409, the first write survives (deterministic lock-held race)", async () => {
    const { h, id, token, responses, statuses } = await lockHeldRace(sql, 1, {
      workouts: [],
      _rev: 1,
      _wid: "w1",
    });
    expect(statuses).toEqual([200, 409]);
    // Postgres queues row locks FIFO, so the first operation started is the one that wins.
    expect(responses[0]!.status).toBe(200);
    expect(await winner(h, token)).toBe("first");
    const [row] = await h.snapshot(id);
    expect(row!.rev).toBe(2);
  });

  it("CA-033 replayed 20 times with parallel pairs: never two 200s, never a lost write", async () => {
    const h = dataHarness(sql);
    const id = await h.profile();
    const token = await h.signIn(id);
    await h.handlers.put(h.put(token, { state: { workouts: [] } }));
    for (let round = 1; round <= 20; round++) {
      const results = await Promise.all(
        ["a", "b"].map((marker) =>
          h.handlers.put(
            h.put(token, { state: { workouts: [{ d: `${round}${marker}` }] }, baseRev: round }),
          ),
        ),
      );
      const statuses = results.map((response) => response.status).sort();
      expect(statuses).toEqual([200, 409]);
      const won = results.findIndex((response) => response.status === 200) === 0 ? "a" : "b";
      expect(await winner(h, token)).toBe(`${round}${won}`);
    }
    expect((await h.snapshot(id))[0]!.rev).toBe(21);
  });

  it("CA-033 concurrent first writes on a missing row with baseRev 0: exactly one 200, one 409", async () => {
    const { h, id, token, responses, statuses } = await lockHeldRace(sql, 0);
    expect(statuses).toEqual([200, 409]);
    const conflict = responses.find((response) => response.status === 409)!;
    expect((await conflict.json()) as { rev: number }).toMatchObject({ error: "conflict", rev: 1 });
    expect(await winner(h, token)).toBe("first");
    expect((await h.snapshot(id)).length).toBe(1);
  });

  it("CA-074 concurrent first writes without parallel luck: parallel pairs on a missing row never produce two 200s", async () => {
    for (let round = 0; round < 10; round++) {
      const h = dataHarness(sql);
      const id = await h.profile(`P${round}`);
      const token = await h.signIn(id);
      const results = await Promise.all(
        ["a", "b"].map((marker) =>
          h.handlers.put(h.put(token, { state: { workouts: [{ d: marker }] }, baseRev: 0 })),
        ),
      );
      expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    }
  });

  it("CA-033 @pooled the concurrency files pass through the local transaction-mode pooler with prepare:false", async () => {
    const pooled = connectPooled();
    try {
      const first = await lockHeldRace(pooled, 0);
      expect(first.statuses).toEqual([200, 409]);
      expect(await winner(first.h, first.token)).toBe("first");
      const second = await lockHeldRace(pooled, 1, { workouts: [], _rev: 1, _wid: "w1" });
      expect(second.statuses).toEqual([200, 409]);
      expect((await second.h.snapshot(second.id))[0]!.rev).toBe(2);
    } finally {
      await pooled.end();
    }
  });
});
