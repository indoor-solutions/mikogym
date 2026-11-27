import type { SessionRecord, SessionStore } from "../ports";

/** In-memory SessionStore for unit tests (same contract as the Postgres adapter, integration-tested). */
export function makeInMemorySessionStore(): SessionStore {
  const rows = new Map<string, SessionRecord & { revoked: boolean }>();
  const key = (hash: Buffer) => hash.toString("hex");
  return {
    async create({ tokenHash, ...rest }) {
      rows.set(key(tokenHash), { ...rest, revoked: false });
    },
    async resolve(tokenHash, allowList) {
      const row = rows.get(key(tokenHash));
      if (!row || row.revoked || row.expiresAt.getTime() <= Date.now()) return null;
      if (!allowList.has(row.admittedEmail.toLowerCase())) {
        for (const other of rows.values()) {
          if (!allowList.has(other.admittedEmail.toLowerCase())) other.revoked = true;
        }
        return null;
      }
      return {
        profileId: row.profileId,
        admittedEmail: row.admittedEmail,
        providerAuthAt: row.providerAuthAt,
        expiresAt: row.expiresAt,
      };
    },
    async revoke(tokenHash) {
      const row = rows.get(key(tokenHash));
      if (row) row.revoked = true;
    },
    async revokeAllForProfile(profileId) {
      for (const row of rows.values()) if (row.profileId === profileId) row.revoked = true;
    },
  };
}
