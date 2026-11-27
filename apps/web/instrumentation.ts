/** Validate configuration when the server boots (runtime only), so a missing variable fails fast. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { config } = await import("@/modules/shared/config");
  config.get();
  // The fake identity provider is an auth bypass: refuse it at boot unless the origin is loopback.
  const { parseIdentityProviderChoice } =
    await import("@/modules/auth/adapters/select-identity-provider");
  parseIdentityProviderChoice(process.env);
}
