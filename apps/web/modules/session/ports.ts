import type { AllowList } from "@mikogym/domain";

export type SessionRecord = {
  profileId: string;
  admittedEmail: string;
  providerAuthAt: Date;
  expiresAt: Date;
};

export type NewSession = {
  tokenHash: Buffer;
  profileId: string;
  admittedEmail: string;
  providerAuthAt: Date;
  expiresAt: Date;
};

export interface SessionStore {
  create(input: NewSession): Promise<void>;
  /**
   * Not revoked, not expired, profile alive and `admittedEmail` still in `allowList` (D10). A session refused for an
   * unlisted e-mail is revoked, and so is every other session of an unlisted e-mail (CA-090); a failed revocation
   * still answers null (fail closed).
   */
  resolve(tokenHash: Buffer, allowList: AllowList): Promise<SessionRecord | null>;
  /** Idempotent. */
  revoke(tokenHash: Buffer): Promise<void>;
  /** Idempotent; scoped by `profile_id`. */
  revokeAllForProfile(profileId: string): Promise<void>;
}
