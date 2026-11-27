export function verifyVendor(options: { root: string }): { ok: boolean; errors: string[] };
export function buildManifest(options: { root: string; commit: string }): {
  commit: string;
  files: Record<string, string>;
};
