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

export interface FlowStore {
  /**
   * Prunes, throttles per client address, bounds growth by eviction (never by refusing) and inserts the flow, in one
   * transaction. `throttled` means nothing was inserted.
   */
  start(flow: NewFlow): Promise<{ ok: true } | { ok: false; reason: "throttled" }>;
}
