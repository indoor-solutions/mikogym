import type { JsonBody } from "../../shared/read-json-body";
import type { AccountRepository, DeleteOutcome } from "../ports";

/** A provider sign-in newer than this proves the browser still completes Google as the same subject (CA-043). */
export const REAUTH_WINDOW_SECONDS = 300;

/** The provider (Supabase Auth admin) refused or could not be reached: nothing of ours was changed (CA-076). */
export class IdentityUnavailableError extends Error {
  constructor(cause: unknown) {
    super("identity provider unavailable", { cause });
    this.name = "IdentityUnavailableError";
  }
}

/** The door checks in SRS order after the session: the typed name (CA-042), then the reauth proof (CA-043). */
export function doorRefusal(input: {
  profileName: string;
  providerAuthAt: Date;
  body: JsonBody;
  now: Date;
}): "confirm-name" | "reauth-required" | null {
  const { body } = input;
  if (typeof body.name !== "string" || body.name.trim() !== input.profileName)
    return "confirm-name";
  const age = input.now.getTime() - input.providerAuthAt.getTime();
  if (body.provider !== true || age > REAUTH_WINDOW_SECONDS * 1000) return "reauth-required";
  return null;
}

export async function deleteAccount(
  deps: {
    repo: AccountRepository;
    identity: { discard(identity: { providerUserId: string }): Promise<void> };
  },
  input: { profileId: string; sessionTokenHash: Buffer },
): Promise<DeleteOutcome> {
  return deps.repo.deleteAccount({
    ...input,
    reauthWindowSeconds: REAUTH_WINDOW_SECONDS,
    discardAuthUser: async (providerUserId) => {
      try {
        await deps.identity.discard({ providerUserId });
      } catch (error) {
        throw new IdentityUnavailableError(error);
      }
    },
  });
}
