// mikogym patch flag (vendor/PATCHES.md, ADR 0002 / D7). Every mikogym deviation from upstream is a
// branch behind this call, so the upstream test suite runs unchanged when the flag is unset.
// A function, not a constant: tests flip the flag with vi.stubEnv after the module is loaded.
export const isMikogym = () => import.meta.env.VITE_MIKOGYM === '1'
