import type { NameClaims } from "@mikogym/domain";

/** Identity verified by the provider (Google). Admission decisions never trust anything else. */
export type VerifiedIdentity = {
  /** Provider-side (Supabase Auth) user id, the one `discard` deletes. */
  providerUserId: string;
  /** The Google subject: identifies a profile (the e-mail only admits). */
  subject: string;
  email: string;
  emailVerified: boolean;
  claims: NameClaims;
};

export type IdentityError = {
  kind: "provider_error" | "missing_code" | "pkce_missing" | "exchange_failed" | "non_google";
  /** Present when the provider already created a user that must be discarded. */
  providerUserId?: string;
};

export type CompleteResult =
  | { ok: true; identity: VerifiedIdentity; setCookies: string[] }
  | { ok: false; error: IdentityError; setCookies: string[] };

/** Google behind a port (ADR 0004): the fake adapter serves unit, integration and e2e. */
export interface IdentityProvider {
  /** Builds the provider redirect. `setCookies` carries provider state (the PKCE verifier). */
  start(input: {
    callbackUrl: string;
    /** `select_account` only, for reauth. Google rejects `prompt=login` (A-05). */
    prompt?: "select_account";
  }): Promise<{ redirectUrl: string; setCookies: string[] }>;
  /** Never throws: every failure is an `IdentityError`. `setCookies` clears provider cookies. */
  complete(request: Request, code: string | null): Promise<CompleteResult>;
  /** Deletes the provider-side user. Called on every denial and error that created one, never on admit. */
  discard(identity: { providerUserId: string }): Promise<void>;
}

export type FlowMode = "web" | "reauth";

export type NewFlow = {
  stateHash: Buffer;
  bindingHash: Buffer;
  clientHash: Buffer;
  mode: FlowMode;
  /** The signed-in profile for reauth, else null. */
  profileId: string | null;
  expiresAt: Date;
};

export type ClaimedFlow = { mode: FlowMode; profileId: string | null };

export interface FlowStore {
  /**
   * The atomic claim (CA-006): marks the flow used only while it is unused, unexpired and bound to this browser.
   * `null` for an unknown, used or expired state, or a binding that does not match.
   */
  claim(stateHash: Buffer, bindingHash: Buffer): Promise<ClaimedFlow | null>;
  /**
   * Prunes, throttles per client address, bounds growth by eviction (never by refusing) and inserts the flow, in one
   * transaction. `throttled` means nothing was inserted.
   */
  start(flow: NewFlow): Promise<{ ok: true } | { ok: false; reason: "throttled" }>;
}

export type SignInInput = {
  identity: VerifiedIdentity;
  sessionTokenHash: Buffer;
  sessionExpiresAt: Date;
  providerAuthAt: Date;
  /** The session already in the browser's cookie, revoked in the same transaction. */
  revokeTokenHash: Buffer | null;
  newProfileId: () => string;
  /** Injected tail for the name fallback (the domain has no clock or randomness). */
  suffix: () => string;
};

export type ReauthInput = {
  profileId: string;
  /** The fresh verified identity: its subject must still be the profile's, its e-mail becomes `admitted_email`. */
  identity: VerifiedIdentity;
  sessionTokenHash: Buffer;
  sessionExpiresAt: Date;
  providerAuthAt: Date;
  /** The session the browser holds, revoked in the same transaction. */
  revokeTokenHash: Buffer | null;
};

export interface ProfileDirectory {
  /**
   * One transaction: assigns the name under a transaction-level advisory lock, upserts the profile by Google subject
   * (created with the claims-derived name), inserts the session and revokes the previous one. All or nothing.
   */
  signIn(input: SignInInput): Promise<{ profileId: string; created: boolean }>;
  /** Revokes every session of the profile that holds this Google subject; a no-op for an unknown subject. */
  revokeSessionsOfSubject(subject: string): Promise<void>;
  hasProfileForAuthUser(authUserId: string): Promise<boolean>;
  /** The profile that holds this Google subject, or null. */
  profileIdOfSubject(subject: string): Promise<string | null>;
  /**
   * The atomic reauth claim (CA-047): locks the profile only while it still holds `identity.subject`, then, in the same
   * transaction, locks the held session (`revokeTokenHash`: must be this profile's, unrevoked and unexpired), inserts
   * the fresh session and revokes the held one. `false` (nothing written) when the profile is gone, no longer holds the
   * subject, or the held session is no longer live (or absent); never creates a profile.
   */
  reauth(input: ReauthInput): Promise<boolean>;
  /** Scoped by profile id; null when the profile no longer exists. */
  findById(profileId: string): Promise<{ id: string; name: string } | null>;
}
