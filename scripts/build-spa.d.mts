export function assertMikogymBuild(env: Record<string, string | undefined>): void;
export function copySpa(options: { distDir: string; publicDir: string }): void;
export const DEFAULT_SOURCE_URL: string;
export function spaBuildEnv(
  env: Record<string, string | undefined>,
): Record<string, string | undefined>;
