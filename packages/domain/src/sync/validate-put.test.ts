import { describe, expect, it } from "vitest";
import { validatePut } from "./validate-put";

// Ports api/server.js:3181-3204 (PUT /api/data shape checks).
describe("RF-005 PUT body validation", () => {
  it("CA-034 refuses {} and {_rev:5} as state with 400 state required", () => {
    expect(validatePut({ state: {} })).toEqual({ ok: false, error: "state required" });
    expect(validatePut({ state: { _rev: 5 } })).toEqual({ ok: false, error: "state required" });
    expect(validatePut({ state: { _rev: 5, _ts: 1 } })).toEqual({
      ok: false,
      error: "state required",
    });
    expect(validatePut({})).toEqual({ ok: false, error: "state required" });
    expect(validatePut({ state: "x" })).toEqual({ ok: false, error: "state required" });
  });

  it("CA-035 refuses workouts or routines that are neither array nor null with 400 invalid state", () => {
    expect(validatePut({ state: { workouts: {} } })).toEqual({ ok: false, error: "invalid state" });
    expect(validatePut({ state: { routines: "x" } })).toEqual({
      ok: false,
      error: "invalid state",
    });
    expect(validatePut({ state: { workouts: null, routines: null } }).ok).toBe(true);
    expect(validatePut({ state: { theme: "dark" } }).ok).toBe(true);
  });

  it("CA-035 refuses an array state with 400 invalid state", () => {
    expect(validatePut({ state: [1] })).toEqual({ ok: false, error: "invalid state" });
  });

  it("CA-036 drops non-object entries from workouts and routines and keeps the rest", () => {
    const result = validatePut({
      state: { workouts: [{ id: 1 }, null, 3, [1], { id: 2 }], routines: [{ id: "r" }, "x"] },
    });
    expect(result).toEqual({
      ok: true,
      state: { workouts: [{ id: 1 }, { id: 2 }], routines: [{ id: "r" }] },
    });
  });
});
