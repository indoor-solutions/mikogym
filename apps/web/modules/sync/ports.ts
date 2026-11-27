import type { Doc, StoredState } from "@mikogym/domain";

export type CurrentState =
  { kind: "no-profile" } | { kind: "missing" } | { kind: "unreadable" } | { kind: "doc"; doc: Doc };

export type LockedState = {
  current: CurrentState;
  /** Writes `state`, `rev` and `wid` in ONE statement (RF-005). */
  write(stored: StoredState): Promise<void>;
};

export interface StateRepository {
  /** The stored JSON text and its revision, or null when the profile has no state yet. */
  readText(profileId: string): Promise<{ text: string; rev: number } | null>;
  /** `rev` and `wid` only: NEVER selects the state text (RF-005, CA-086). Zero/null when there is no row. */
  readRev(profileId: string): Promise<{ rev: number; wid: string | null }>;
  /**
   * One transaction that locks the profile row FIRST (so concurrent first writes on a missing state row serialize,
   * A-08/B-05) and only then reads the state. Row-level lock, safe behind a transaction pooler. The transaction rolls
   * back when `fn` throws; a `fn` that returns without calling `write` leaves the rows untouched.
   */
  withLockedState<T>(profileId: string, fn: (locked: LockedState) => Promise<T>): Promise<T>;
}
