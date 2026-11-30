import { describe, expect, it } from 'vitest'
import { mikogymBrand } from '../../scripts/mikogym-brand.mjs'

/* RF-008 P4 / RNF-010 (AGPL source offer): a mikogym build must not ship without the source URL the footer
   offers. The plugin refuses at build time instead of letting the footer fall back to no link. */
const config = { root: '/tmp/x', build: { outDir: 'dist' } }

describe('RNF-010 mikogymBrand source offer', () => {
  it('RNF-010 the mikogym build fails at configResolved when VITE_SOURCE_URL is unset, empty or blank', () => {
    for (const env of [{ VITE_MIKOGYM: '1' }, { VITE_MIKOGYM: '1', VITE_SOURCE_URL: '' }, { VITE_MIKOGYM: '1', VITE_SOURCE_URL: '  ' }]) {
      const [plugin] = mikogymBrand(env)
      expect(() => plugin.configResolved(config)).toThrow(/VITE_SOURCE_URL/)
    }
  })

  it('RNF-010 the mikogym build resolves its config when VITE_SOURCE_URL is set', () => {
    const [plugin] = mikogymBrand({ VITE_MIKOGYM: '1', VITE_SOURCE_URL: 'https://github.com/indoor-solutions/mikogym' })
    expect(() => plugin.configResolved(config)).not.toThrow()
  })

  it('RNF-010 control: flag unset, no plugin, so an upstream build never asks for a source URL', () => {
    expect(mikogymBrand({})).toEqual([])
    expect(mikogymBrand({ VITE_SOURCE_URL: '' })).toEqual([])
  })
})
