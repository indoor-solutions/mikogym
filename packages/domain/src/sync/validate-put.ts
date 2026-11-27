import type { Doc } from "./commit-state";

export type ValidatedPut =
  { ok: true; state: Doc } | { ok: false; error: "state required" | "invalid state" };

const isRecord = (value: unknown): value is Doc =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Keeps only object entries (api/server.js:287-288 `records`). */
const records = (value: unknown): unknown[] => (Array.isArray(value) ? value.filter(isRecord) : []);

const isListOrAbsent = (value: unknown): boolean => value == null || Array.isArray(value);

/** PUT /api/data shape checks (api/server.js:3181-3204). */
export function validatePut(body: Record<string, unknown>): ValidatedPut {
  const state = body.state;
  if (!state || typeof state !== "object") return { ok: false, error: "state required" };
  if (!Array.isArray(state) && !Object.keys(state).some((k) => k !== "_rev" && k !== "_ts")) {
    return { ok: false, error: "state required" };
  }
  const doc = state as Doc;
  if (Array.isArray(state) || !isListOrAbsent(doc.workouts) || !isListOrAbsent(doc.routines)) {
    return { ok: false, error: "invalid state" };
  }
  for (const key of ["workouts", "routines"]) {
    if (Array.isArray(doc[key])) doc[key] = records(doc[key]);
  }
  return { ok: true, state: doc };
}
