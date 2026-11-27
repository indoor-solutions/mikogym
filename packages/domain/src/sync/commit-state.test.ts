import { describe, expect, it } from "vitest";
import { commitState, type Doc, type StampPut } from "./commit-state";
import { vendoredStampPut } from "./testing/vendored-stamp-put";

let counter = 0;
const newWid = () => (++counter).toString(16).padStart(16, "0");
const deps = { stampPut: vendoredStampPut, newWid };
const stored = (result: { stored: { text: string } | null }): Doc =>
  JSON.parse(result.stored!.text) as Doc;

// Ports api/server.js:530-584 (commitState).
describe("RF-005 commitState", () => {
  it("CA-029 first write answers {ok:true, ts, rev:1, wid} and ts echoes the client _ts or null", () => {
    const first = commitState(null, { workouts: [] }, {}, deps);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      ok: true,
      ts: null,
      rev: 1,
      wid: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    const withTs = commitState(null, { workouts: [], _ts: 1234 }, {}, deps);
    expect((withTs.body as { ts: number }).ts).toBe(1234);
  });

  it("CA-030 a write over the current rev advances rev by 1 and changes _wid (16 hex chars)", () => {
    const first = commitState(null, { workouts: [] }, {}, deps);
    const cur = stored(first);
    const second = commitState(
      cur,
      { workouts: [{ id: 1 }] },
      { overRead: true, stamped: true },
      deps,
    );
    const next = stored(second);
    expect(next._rev).toBe(2);
    expect(next._wid).toMatch(/^[0-9a-f]{16}$/);
    expect(next._wid).not.toBe(cur._wid);
    expect(second.body).toMatchObject({ rev: 2, wid: next._wid });
    expect(second.stored).toMatchObject({ rev: 2, wid: next._wid });
  });

  it("CA-037 removes state.active before storing", () => {
    const result = commitState(null, { workouts: [], active: { id: "w" } }, {}, deps);
    expect(stored(result)).not.toHaveProperty("active");
  });

  it("CA-038 keeps the stored resetAt and resetIds when the stored resetAt is newer", () => {
    const cur: Doc = { workouts: [], resetAt: 200, resetIds: { a: 1 }, _rev: 3, _wid: "w1" };
    const result = commitState(
      cur,
      { workouts: [], resetAt: 100, resetIds: { b: 2 } },
      { stamped: true },
      deps,
    );
    expect(stored(result)).toMatchObject({ resetAt: 200, resetIds: { a: 1 } });
  });

  it("CA-039 keeps only the last 50 ancestors in _wids", () => {
    let cur: Doc | null = null;
    let lastWid = "";
    for (let i = 0; i < 55; i++) {
      const result = commitState(
        cur,
        { workouts: [] },
        { stamped: true, overRead: cur !== null },
        deps,
      );
      const doc = stored(result);
      lastWid = doc._wid as string;
      cur = doc;
    }
    const wids = cur!._wids as string[];
    expect(wids).toHaveLength(50);
    expect(wids).not.toContain(lastWid);
    expect(cur!._rev).toBe(55);
  });

  it("CA-041 stores _rev = cur+2 and answers rev cur+1 when stampPut put content back for a non-stamping writer", () => {
    // A field the writer does not know (futureField) is put back by keepUnknown (sync-stamps.js:546).
    const cur: Doc = { workouts: [], futureField: "kept", _rev: 4, _wid: "aaaaaaaaaaaaaaaa" };
    const result = commitState(cur, { workouts: [] }, { stamped: false, overRead: true }, deps);
    const doc = stored(result);
    expect(doc.futureField).toBe("kept");
    expect(doc._rev).toBe(6);
    expect(result.body).toMatchObject({ ok: true, rev: 5 });
    expect(result.stored).toMatchObject({ rev: 6, wid: doc._wid });
  });

  it("RF-005 answers 400 invalid state when stampPut throws RangeError", () => {
    const boom: StampPut = () => {
      throw new RangeError("Maximum call stack size exceeded");
    };
    const result = commitState(null, { workouts: [] }, {}, { stampPut: boom, newWid });
    expect(result).toEqual({ status: 400, body: { error: "invalid state" }, stored: null });
  });

  it("RF-005 stores wid null when the committed document has no _wid", () => {
    const noWid = () => undefined as unknown as string;
    const result = commitState(
      null,
      { workouts: [] },
      {},
      { stampPut: vendoredStampPut, newWid: noWid },
    );
    expect(result.stored?.wid).toBeNull();
  });
});
