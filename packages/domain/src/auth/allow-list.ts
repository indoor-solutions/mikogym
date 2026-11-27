/** Family-only deployment: the allow-list holds at most four addresses (RF-001). */
export const MAX_ALLOWED_EMAILS = 4;

export type AllowList = ReadonlySet<string>;

const normalize = (email: string): string => email.trim().toLowerCase();

/** Comma-separated, trimmed, lower-cased. More than four addresses fails at config parse. */
export function parseAllowList(raw: string | undefined): AllowList {
  const list = new Set(
    (raw ?? "")
      .split(",")
      .map(normalize)
      .filter((email) => email !== ""),
  );
  if (list.size > MAX_ALLOWED_EMAILS) {
    throw new Error(
      `ALLOWED_EMAILS holds at most ${MAX_ALLOWED_EMAILS} addresses (got ${list.size})`,
    );
  }
  return list;
}

/** Admission needs a verified e-mail that is on the list, case-insensitively (CA-003, CA-004). */
export function admits(
  identity: { email: string; emailVerified: boolean },
  list: AllowList,
): boolean {
  return identity.emailVerified === true && list.has(normalize(identity.email));
}
