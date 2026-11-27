import { nameFor, nameKey } from "@mikogym/domain";
import type { Sql } from "postgres";
import { guardStore } from "../../shared/store-unavailable";
import type { ProfileDirectory } from "../ports";

const NAME_LOCK = "mikogym:profile-name";
const MAX_NAME_ATTEMPTS = 5;

function isNameKeyViolation(error: unknown): boolean {
  const e = error as { code?: string; constraint_name?: string } | null;
  return e?.code === "23505" && (e.constraint_name ?? "").includes("name_key");
}

/**
 * Profiles and sign-in sessions in Postgres. `hooks.afterNameChosen` is a test seam (simulates a name taken between
 * the read and the insert); production passes none.
 */
export function makePostgresProfileDirectory(
  sql: Sql,
  hooks: { afterNameChosen?: (db: Sql, name: string) => Promise<void> } = {},
): ProfileDirectory {
  return {
    async signIn(input) {
      const { identity } = input;
      return sql.begin(async (tx) => {
        // Transaction-level lock (never session-level, so it is safe behind a transaction pooler): name assignment.
        await tx`select pg_advisory_xact_lock(hashtext(${NAME_LOCK}))`;
        const [existing] = await tx<{ id: string }[]>`
          select id from public.profiles where google_sub = ${identity.subject}
        `;
        let profileId: string;
        let created = false;
        if (existing) {
          profileId = existing.id;
          await tx`update public.profiles set auth_user_id = ${identity.providerUserId} where id = ${profileId}`;
        } else {
          profileId = "";
          for (let attempt = 1; ; attempt++) {
            const keys = await tx<{ name_key: string }[]>`select name_key from public.profiles`;
            const taken = new Set(keys.map((row) => row.name_key));
            const name = nameFor(identity.claims, (n) => taken.has(nameKey(n)), input.suffix);
            await hooks.afterNameChosen?.(tx as unknown as Sql, name);
            const id = input.newProfileId();
            try {
              // A SAVEPOINT keeps the transaction alive when the unique name_key is violated.
              await tx.savepoint(async (sp) => {
                await sp`
                  insert into public.profiles (id, name, name_key, google_sub, auth_user_id)
                  values (${id}, ${name}, ${nameKey(name)}, ${identity.subject}, ${identity.providerUserId})
                `;
              });
              profileId = id;
              created = true;
              break;
            } catch (error) {
              if (!isNameKeyViolation(error) || attempt >= MAX_NAME_ATTEMPTS) throw error;
            }
          }
        }
        await tx`
          insert into public.app_sessions (token_hash, profile_id, admitted_email, provider_auth_at, expires_at)
          values (${input.sessionTokenHash}, ${profileId}, ${identity.email.toLowerCase()}, ${input.providerAuthAt}, ${input.sessionExpiresAt})
        `;
        if (input.revokeTokenHash) {
          await tx`
            update public.app_sessions set revoked_at = now()
            where token_hash = ${input.revokeTokenHash} and revoked_at is null
          `;
        }
        return { profileId, created };
      });
    },

    async profileIdOfSubject(subject) {
      const [row] = await sql<{ id: string }[]>`
        select id from public.profiles where google_sub = ${subject}
      `;
      return row?.id ?? null;
    },

    async reauth(input) {
      const { identity } = input;
      return sql.begin(async (tx) => {
        const [locked] = await tx<{ id: string }[]>`
          select id from public.profiles
          where id = ${input.profileId} and google_sub = ${identity.subject}
          for update
        `;
        if (!locked) return false;
        // The HELD session must still be live: a logout-all that landed after the door check refuses the swap (CA-077).
        if (!input.revokeTokenHash) return false;
        const [held] = await tx<{ token_hash: Buffer }[]>`
          select token_hash from public.app_sessions
          where token_hash = ${input.revokeTokenHash} and profile_id = ${input.profileId}
            and revoked_at is null and expires_at > now()
          for update
        `;
        if (!held) return false;
        await tx`update public.profiles set auth_user_id = ${identity.providerUserId} where id = ${input.profileId}`;
        await tx`
          insert into public.app_sessions (token_hash, profile_id, admitted_email, provider_auth_at, expires_at)
          values (${input.sessionTokenHash}, ${input.profileId}, ${identity.email.toLowerCase()}, ${input.providerAuthAt}, ${input.sessionExpiresAt})
        `;
        await tx`
          update public.app_sessions set revoked_at = now()
          where token_hash = ${input.revokeTokenHash} and profile_id = ${input.profileId} and revoked_at is null
        `;
        return true;
      });
    },

    async revokeSessionsOfSubject(subject) {
      await sql`
        update public.app_sessions set revoked_at = now()
        where revoked_at is null
          and profile_id in (select id from public.profiles where google_sub = ${subject})
      `;
    },

    async findById(profileId) {
      const [row] = await guardStore(
        () => sql<{ id: string; name: string }[]>`
          select id, name from public.profiles where id = ${profileId}
        `,
      );
      return row ?? null;
    },

    async hasProfileForAuthUser(authUserId) {
      const rows =
        await sql`select 1 from public.profiles where auth_user_id = ${authUserId} limit 1`;
      return rows.length > 0;
    },
  };
}
