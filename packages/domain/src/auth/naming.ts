/** Case/accent fold used for profile-name uniqueness (upstream api/password.js:117). */
export const nameKey = (name: string): string =>
  String(name || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase();

export type NameClaims = {
  name?: unknown;
  preferred_username?: unknown;
  nickname?: unknown;
  email?: unknown;
};

const CONTROL = /[\u0000-\u001f\u007f]/g;

/**
 * A name for a new profile, unique among taken names (upstream api/oidc/accounts.js:66-73).
 * `suffix` replaces upstream's `Date.now()` base36 tail: the domain has no clock.
 */
export function nameFor(
  claims: NameClaims,
  taken: (name: string) => boolean,
  suffix: () => string,
): string {
  const email = typeof claims.email === "string" ? claims.email.split("@")[0] : "";
  const pick = [claims.name, claims.preferred_username, claims.nickname, email].find(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  const base =
    String(pick ?? "Lifter")
      .replace(CONTROL, "")
      .trim()
      .slice(0, 36) || "Lifter";
  if (!taken(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken(`${base} ${i}`)) return `${base} ${i}`;
  return `${base} ${suffix()}`;
}
