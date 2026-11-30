// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
afterEach(() => {
  act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
  vi.unstubAllEnvs()
})

describe('RF-008 P3 brand logo', () => {
  it('CA-054 BrandLogo renders the mikogym mark in the mikogym build and the upstream mark otherwise', async () => {
    const { BrandLogo, flag } = await withFlag({ BrandLogo: async () => (await import('../components/BrandLogo.jsx')).default, flag: () => import('./flag.js') })
    expect(flag.isMikogym()).toBe(true) // control
    const mk = mount(<BrandLogo size={36} />)
    expect(mk.textContent).toBe('mikogym')
    const img = mk.querySelector('img')
    expect(img.getAttribute('src')).toBe('icon-180.png')
    expect(img.getAttribute('alt')).toBe('')
    expect(mk.querySelector('.brand-lockup-mark')).toBe(null)

    vi.stubEnv('VITE_MIKOGYM', '')
    vi.resetModules()
    const { default: Upstream } = await import('../components/BrandLogo.jsx')
    const up = mount(<Upstream size={36} />)
    expect(up.textContent).toBe('openGym')
    expect(up.querySelector('.brand-lockup-mark')).not.toBe(null)
    expect(up.querySelector('img')).toBe(null)
  })
})
