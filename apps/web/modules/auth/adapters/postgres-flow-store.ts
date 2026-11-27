import type { Sql } from "postgres";
import type { FlowStore } from "../ports";

/** More than this many flows from one address in the window gives `throttled` (CA-073). */
export const THROTTLE_MAX = 30;
export const THROTTLE_WINDOW_SECONDS = 60;
/** Unexpired rows kept; above it the heaviest buckets' unused rows are evicted, never refusing a start (CA-089). */
export const MAX_UNEXPIRED_FLOWS = 5000;

export function makePostgresFlowStore(
  sql: Sql,
  options: { maxUnexpired?: number } = {},
): FlowStore {
  const maxUnexpired = options.maxUnexpired ?? MAX_UNEXPIRED_FLOWS;
  return {
    async claim(stateHash, bindingHash) {
      // The single-use claim: only an unused, unexpired flow bound to this browser's cookie is consumed.
      const [row] = await sql<{ mode: "web" | "reauth"; profile_id: string | null }[]>`
        update public.oidc_flows set used_at = now()
        where state_hash = ${stateHash} and binding_hash = ${bindingHash}
          and used_at is null and expires_at > now()
        returning mode, profile_id
      `;
      return row ? { mode: row.mode, profileId: row.profile_id } : null;
    },
    async start(flow) {
      return sql.begin(async (tx) => {
        // Prune. Used rows younger than the window stay: the throttle still counts them.
        await tx`
          delete from public.oidc_flows
          where expires_at < now()
             or (used_at is not null and created_at < now() - make_interval(secs => ${THROTTLE_WINDOW_SECONDS}))
        `;
        const [recent] = await tx<{ n: number }[]>`
          select count(*)::int as n from public.oidc_flows
          where client_hash = ${flow.clientHash}
            and created_at >= now() - make_interval(secs => ${THROTTLE_WINDOW_SECONDS})
        `;
        if (recent!.n >= THROTTLE_MAX) return { ok: false as const, reason: "throttled" as const };

        const [total] = await tx<{ n: number }[]>`
          select count(*)::int as n from public.oidc_flows where expires_at >= now()
        `;
        const excess = total!.n - maxUnexpired + 1; // leaves room for the row inserted below
        if (excess > 0) {
          // Victims: unused rows, heaviest client_hash bucket first, oldest first. `for update skip locked` goes on
          // the outer select (Postgres rejects it where window functions or aggregates are), so concurrent starts
          // never wait on each other's victims.
          await tx`
            delete from public.oidc_flows
            where state_hash in (
              select f.state_hash from public.oidc_flows f
              where f.state_hash in (
                select state_hash from (
                  select state_hash, created_at,
                         count(*) over (partition by client_hash) as bucket
                  from public.oidc_flows
                  where used_at is null and expires_at >= now()
                ) ranked
                order by bucket desc, created_at asc
                limit ${excess}
              )
              for update skip locked
            )
          `;
        }
        await tx`
          insert into public.oidc_flows (state_hash, binding_hash, client_hash, mode, profile_id, expires_at)
          values (${flow.stateHash}, ${flow.bindingHash}, ${flow.clientHash}, ${flow.mode}, ${flow.profileId}, ${flow.expiresAt})
        `;
        return { ok: true as const };
      });
    },
  };
}
