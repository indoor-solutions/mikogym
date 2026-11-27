import type { IdentityProvider } from "../ports";

type Env = Record<string, string | undefined>;

export type IdentityProviderFactories = {
  supabase: () => IdentityProvider;
  fake: () => IdentityProvider;
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isLoopbackUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol.startsWith("http") && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * The fake IdP is an auth bypass: it is selectable only when ORIGIN is loopback and VERCEL_ENV is unset; otherwise
 * this throws (called from `instrumentation.ts` at boot, and again on selection).
 */
export function parseIdentityProviderChoice(env: Env): "supabase" | "fake" {
  const raw = env.AUTH_IDENTITY_PROVIDER?.trim();
  if (!raw || raw === "supabase") return "supabase";
  if (raw !== "fake") {
    throw new Error(`AUTH_IDENTITY_PROVIDER must be "supabase" or "fake"; got "${raw}"`);
  }
  if (env.VERCEL_ENV) {
    throw new Error("AUTH_IDENTITY_PROVIDER=fake is refused when VERCEL_ENV is set");
  }
  if (!env.ORIGIN || !isLoopbackUrl(env.ORIGIN)) {
    throw new Error("AUTH_IDENTITY_PROVIDER=fake is refused unless ORIGIN is a loopback origin");
  }
  return "fake";
}

export function selectIdentityProvider(
  env: Env,
  factories: IdentityProviderFactories,
): IdentityProvider {
  return parseIdentityProviderChoice(env) === "fake" ? factories.fake() : factories.supabase();
}
