import type { Sql } from "postgres";
import { guardStore } from "../../shared/store-unavailable";
import type { SessionStore } from "../ports";

export function makePostgresSessionStore(sql: Sql): SessionStore {
  return {
    async create({ tokenHash, profileId, admittedEmail, providerAuthAt, expiresAt }) {
      await sql`
        insert into public.app_sessions (token_hash, profile_id, admitted_email, provider_auth_at, expires_at)
        values (${tokenHash}, ${profileId}, ${admittedEmail.toLowerCase()}, ${providerAuthAt}, ${expiresAt})
      `;
    },

    async resolve(tokenHash, allowList) {
      const [row] = await guardStore(
        () => sql<
          { profile_id: string; admitted_email: string; provider_auth_at: Date; expires_at: Date }[]
        >`
          select s.profile_id, s.admitted_email, s.provider_auth_at, s.expires_at
          from public.app_sessions s
          join public.profiles p on p.id = s.profile_id
          where s.token_hash = ${tokenHash} and s.revoked_at is null and s.expires_at > now()
        `,
      );
      if (!row) return null;
      const listed = [...allowList].map((email) => email.toLowerCase());
      if (!listed.includes(row.admitted_email.toLowerCase())) {
        // D10 / CA-090: revoke every live session of any unlisted e-mail, so a later re-add never revives them.
        // An EMPTY list is a misconfiguration, not a decision: `<> all('{}')` is true for every row and would revoke
        // every session for good. Refuse (fail closed) without sweeping.
        if (listed.length === 0) return null;
        try {
          await sql`
            update public.app_sessions set revoked_at = now()
            where revoked_at is null and lower(admitted_email) <> all(${sql.array(listed, 25)})
          `;
        } catch {
          // best effort: the refusal below already fails closed
        }
        return null;
      }
      return {
        profileId: row.profile_id,
        admittedEmail: row.admitted_email,
        providerAuthAt: row.provider_auth_at,
        expiresAt: row.expires_at,
      };
    },

    async revoke(tokenHash) {
      await guardStore(
        () =>
          sql`update public.app_sessions set revoked_at = now() where token_hash = ${tokenHash} and revoked_at is null`,
      );
    },

    async revokeAllForProfile(profileId) {
      // Lock order is profile row, then sessions (same as reauth). The shared lock queues this behind a reauth that
      // holds the row `for update`, so the UPDATE below takes its snapshot after that reauth committed and also
      // revokes the session it minted (CA-077).
      await guardStore(() =>
        sql.begin(async (tx) => {
          await tx`select 1 from public.profiles where id = ${profileId} for share`;
          await tx`update public.app_sessions set revoked_at = now() where profile_id = ${profileId} and revoked_at is null`;
        }),
      );
    },
  };
}
