/** Validate configuration when the server boots (runtime only), so a missing variable fails fast. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { config } = await import("@/modules/shared/config");
  config.get();
}
