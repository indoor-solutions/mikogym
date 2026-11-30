// Test helper for src/mikogym/*.test.jsx: turn the mikogym flag on, drop the module cache and import
// the module(s) under test fresh. The caller restores with vi.unstubAllEnvs() in afterEach.
//   const { Login } = await withFlag({ Login: () => import('../views/Login.jsx') })
//   const mod = await withFlag(() => import('../views/Login.jsx'))
import { vi } from 'vitest'

export async function withFlag(loaders) {
  vi.stubEnv('VITE_MIKOGYM', '1')
  vi.resetModules()
  if (typeof loaders === 'function') return loaders()
  const out = {}
  for (const [name, load] of Object.entries(loaders)) out[name] = await load()
  return out
}
