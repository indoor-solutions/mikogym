export type DeleteAccountInput = {
  profileId: string;
  /** The caller's own session: its provider sign-in stamp is the reauth proof, re-verified inside the transaction. */
  sessionTokenHash: Buffer;
  reauthWindowSeconds: number;
  /** Deletes the provider-side (Supabase Auth) user; must tolerate "already gone" and throw on any other failure. */
  discardAuthUser: (authUserId: string) => Promise<void>;
};

/** `gone`: profile or session no longer live (401). `reauth-required`: the proof went stale after the door (403). */
export type DeleteOutcome = { ok: true } | { ok: false; reason: "gone" | "reauth-required" };

export interface AccountRepository {
  /**
   * The atomic claim of RF-006, one transaction: lock the profile, re-verify the live session and its fresh reauth
   * stamp, discard the provider user, delete the profile (state, sessions and flows cascade). Any failure rolls every
   * row back; a refusal writes nothing. Scoped by `profileId`: no other profile is ever touched.
   */
  deleteAccount(input: DeleteAccountInput): Promise<DeleteOutcome>;
}
