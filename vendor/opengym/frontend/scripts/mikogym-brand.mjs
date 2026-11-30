// mikogym build patches (vendor/PATCHES.md P0, ADR 0002 / 0009): a Vite plugin that exists only in a build
// made with VITE_MIKOGYM=1, so an upstream build is byte-for-byte what it was. Returns a list so the caller
// can spread it into `plugins`.
export function mikogymBrand(env = process.env) {
  if (env.VITE_MIKOGYM !== '1') return []
  return [{ name: 'mikogym-brand' }]
}
