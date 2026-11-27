import type { Sql } from "postgres";
import { guardStore } from "../../shared/store-unavailable";
import type { AccountRepository } from "../ports";

export function makePostgresAccountRepository(sql: Sql): AccountRepository {
  return {
    deleteAccount(input) {
      return guardStore(() =>
        sql.begin(async (tx) => {
          const [profile] = await tx<{ auth_user_id: string | null }[]>`
            select auth_user_id::text as auth_user_id from public.profiles
            where id = ${input.profileId}
            for update
          `;
          if (!profile) return { ok: false as const, reason: "gone" as const };

          const [held] = await tx<{ fresh: boolean }[]>`
            select provider_auth_at >= now() - make_interval(secs => ${input.reauthWindowSeconds}) as fresh
            from public.app_sessions
            where token_hash = ${input.sessionTokenHash} and profile_id = ${input.profileId}
              and revoked_at is null and expires_at > now()
          `;
          if (!held) return { ok: false as const, reason: "gone" as const };
          if (!held.fresh) return { ok: false as const, reason: "reauth-required" as const };

          // The provider user first: a failure here throws and rolls the (still empty) transaction back. A failure
          // after it leaves the rows, and the retry is safe because a missing provider user is success (A-09).
          if (profile.auth_user_id) await input.discardAuthUser(profile.auth_user_id);
          await tx`delete from public.profiles where id = ${input.profileId}`;
          return { ok: true as const };
        }),
      );
    },
  };
}
