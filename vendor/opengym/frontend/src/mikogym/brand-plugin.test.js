import { describe, expect, it } from 'vitest'
import { mikogymBrand } from '../../scripts/mikogym-brand.mjs'

describe('SCF-050 mikogymBrand vite plugin gate', () => {
  it('SCF-050 contributes no plugin when VITE_MIKOGYM is unset, and one named mikogym-brand when it is 1', () => {
    expect(mikogymBrand({})).toEqual([])
    expect(mikogymBrand({ VITE_MIKOGYM: '0' })).toEqual([])
    const on = mikogymBrand({ VITE_MIKOGYM: '1' })
    expect(on).toHaveLength(1)
    expect(on[0].name).toBe('mikogym-brand')
  })

  it('SCF-050 vite.config.js registers the plugin and keeps the lines sw-lazy.test.js greps for', async () => {
    const { readFileSync } = await import('node:fs')
    const vite = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8')
    expect(vite).toMatch(/\.\.\.mikogymBrand\(process\.env\)/)
    expect(vite).toMatch(/generateBundle\(_, bundle\) \{ lazy = lazyAssets\(bundle\) \}/)
    expect(vite).toMatch(/stampSw\(readFileSync\(sw, 'utf8'\), \{ stamp, lazy \}\)/)
  })
})
