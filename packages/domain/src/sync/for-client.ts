import type { Doc } from "./commit-state";

/** A stored document as a client gets it, without the server notes `_unstamped` and `_prior` (api/server.js:274-278). */
export function forClient<T extends Doc | null>(stored: T): T {
  if (!stored || typeof stored !== "object" || !("_unstamped" in stored || "_prior" in stored)) {
    return stored;
  }
  const { _unstamped, _prior, ...rest } = stored;
  void _unstamped;
  void _prior;
  return rest as T;
}
