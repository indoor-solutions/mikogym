import type { Doc } from "@mikogym/domain";
import type { Sql } from "postgres";
import { guardStore } from "../../shared/store-unavailable";
import type { CurrentState, StateRepository } from "../ports";

const isDoc = (value: unknown): value is Doc =>
  !!value && typeof value === "object" && !Array.isArray(value);

function parse(text: string): CurrentState {
  try {
    const doc: unknown = JSON.parse(text);
    return isDoc(doc) ? { kind: "doc", doc } : { kind: "unreadable" };
  } catch {
    return { kind: "unreadable" };
  }
}

export function makePostgresStateRepository(sql: Sql): StateRepository {
  return {
    async readText(profileId) {
      const [row] = await guardStore(
        () => sql<{ state: string; rev: number }[]>`
          select state, rev from public.profile_state where profile_id = ${profileId}
        `,
      );
      return row ? { text: row.state, rev: row.rev } : null;
    },

    async readRev(profileId) {
      const [row] = await guardStore(
        () => sql<{ rev: number; wid: string | null }[]>`
          select rev, wid from public.profile_state where profile_id = ${profileId}
        `,
      );
      return row ?? { rev: 0, wid: null };
    },

    async withLockedState(profileId, fn) {
      return (await guardStore(() =>
        sql.begin(async (tx) => {
          // The profile row is the lock: it exists even when the state row does not yet.
          const owner = await tx`select id from public.profiles where id = ${profileId} for update`;
          let current: CurrentState;
          if (owner.length === 0) {
            current = { kind: "no-profile" };
          } else {
            const [row] = await tx<{ state: string }[]>`
            select state from public.profile_state where profile_id = ${profileId}
          `;
            current = row ? parse(row.state) : { kind: "missing" };
          }
          return fn({
            current,
            async write(stored) {
              await tx`
              insert into public.profile_state (profile_id, state, rev, wid)
              values (${profileId}, ${stored.text}, ${stored.rev}, ${stored.wid})
              on conflict (profile_id) do update
                set state = excluded.state, rev = excluded.rev, wid = excluded.wid, updated_at = now()
            `;
            },
          });
        }),
      )) as Awaited<ReturnType<typeof fn>>;
    },
  };
}
