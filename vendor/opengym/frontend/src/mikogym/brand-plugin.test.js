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

describe('RF-008 P3 mikogymBrand hooks', () => {
  const html = `<html><head><title>openGym</title><meta name="theme-color" content="#0c0e12"><meta name="apple-mobile-web-app-title" content="openGym"><meta name="description" content="Personal gym & body weight tracker"></head><body><div id="boot"><svg viewBox="80 140 352 250"><rect/></svg></div><script>fail('openGym could not start on this browser.');fail('openGym is taking too long to start.')</script></body></html>`

  it('CA-054 rebrands title, apple title, description and the boot-error strings, keeps theme-color #0c0e12', async () => {
    const { mikogymBrand } = await import('../../scripts/mikogym-brand.mjs')
    const [plugin] = mikogymBrand({ VITE_MIKOGYM: '1' })
    const out = plugin.transformIndexHtml(html)
    expect(out).toContain('<title>mikogym</title>')
    expect(out).toContain('<meta name="apple-mobile-web-app-title" content="mikogym">')
    expect(out).toContain('<meta name="theme-color" content="#0c0e12">')
    expect(out).not.toMatch(/openGym/)
    expect(out).toContain('mikogym could not start on this browser.')
    expect(out).toContain('<img src="icon-180.png"')
  })
})
