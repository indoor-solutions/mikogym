// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules() })

describe('SCF-050 patch flag', () => {
  it('SCF-050 isMikogym() is false when VITE_MIKOGYM is unset and true when it is "1"', async () => {
    vi.stubEnv('VITE_MIKOGYM', '')
    vi.resetModules()
    const off = await import('./flag.js')
    expect(off.isMikogym()).toBe(false)
    vi.stubEnv('VITE_MIKOGYM', '1')
    expect(off.isMikogym()).toBe(true)
    vi.stubEnv('VITE_MIKOGYM', '0')
    expect(off.isMikogym()).toBe(false)
  })

  it('SCF-050 isMikogym() reflects a later vi.stubEnv without a module reload (call-time evaluation)', async () => {
    vi.stubEnv('VITE_MIKOGYM', '')
    const { isMikogym } = await import('./flag.js')
    expect(isMikogym()).toBe(false)
    vi.stubEnv('VITE_MIKOGYM', '1')
    expect(isMikogym()).toBe(true)
    vi.unstubAllEnvs()
    expect(isMikogym()).toBe(false)
  })

  it('SCF-050 the with-flag helper yields freshly imported modules with isMikogym() true (control assertion)', async () => {
    const before = await import('./flag.js')
    const { flag } = await withFlag({ flag: () => import('./flag.js') })
    expect(flag).not.toBe(before)
    expect(flag.isMikogym()).toBe(true)
  })
})
