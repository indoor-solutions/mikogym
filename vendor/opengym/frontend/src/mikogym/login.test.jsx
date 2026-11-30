// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* RF-008 P1: the sign-in screen of the mikogym build. Same mocks as views/Login.oidc.test.jsx
   (which stays untouched and proves the upstream screen with the flag unset). */
const mocks = vi.hoisted(() => {
  const state = { webauthn: true, config: null }
  state.snapshot = () => ({
    config: state.config, S: {},
    setUser: vi.fn(), adoptProfile: vi.fn(), setGuest: vi.fn(), loadConfig: vi.fn(async () => state.config),
    pushState: vi.fn(), pullState: vi.fn(),
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: vi.fn(), openSheet: vi.fn() })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../lib/api.js', () => ({
  webauthnOK: () => mocks.webauthn, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), BIO: 'your fingerprint', bio: () => 'your fingerprint',
  api: vi.fn(), passkeyAssertion: vi.fn(), passwordLogin: vi.fn(), passwordRegister: vi.fn(), passwordResetRedeem: vi.fn(),
}))
vi.mock('../lib/oidc.js', async orig => ({ ...(await orig()), startWebSignIn: vi.fn() }))
vi.mock('../lib/demo.js', () => ({ DEMO: false, REPO: 'https://example.invalid' }))
vi.mock('../sheets.jsx', () => ({ askAddDeviceData: vi.fn(), confirmSheet: vi.fn() }))

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const buttons = host => [...host.querySelectorAll('button')].map(b => b.textContent)

const GOOGLE_ONLY = { oidc: { label: 'Google', only: true }, allow_guest: false, default_lang: 'es' }

beforeEach(() => { mocks.webauthn = true; mocks.config = GOOGLE_ONLY })
afterEach(() => {
  act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
  vi.unstubAllEnvs()
})

describe('RF-008 P1 login, mikogym build', () => {
  it('CA-052 with oidc.only shows only the Google button: no passkey, password, guest or "Admin? Use your passkey"', async () => {
    const { Login, flag } = await withFlag({ Login: async () => (await import('../views/Login.jsx')).default, flag: () => import('./flag.js') })
    expect(flag.isMikogym()).toBe(true) // control: the flag is on inside the test
    const { setLang } = await import('../lib/i18n.js')
    await setLang('en')
    const page = mount(<Login />)
    expect(buttons(page)).toEqual(['Sign in with Google'])
    const text = page.textContent
    for (const gone of ['passkey', 'Passkey', 'password', 'Admin?', 'Continue without account', 'Create new profile', 'Lost access']) {
      expect(text).not.toContain(gone)
    }
  })

  it('CA-052 the button reads the es string for "Sign in with {0}" with label Google', async () => {
    const { Login } = await withFlag({ Login: async () => (await import('../views/Login.jsx')).default })
    const { setLang } = await import('../lib/i18n.js')
    await setLang('es')
    const page = mount(<Login />)
    expect(buttons(page)).toEqual(['Iniciar sesión con Google'])
  })

  it('CA-052 before the config has arrived (server unreachable at boot) the screen is still only the Google button', async () => {
    mocks.config = null
    const { Login } = await withFlag({ Login: async () => (await import('../views/Login.jsx')).default })
    const { setLang } = await import('../lib/i18n.js')
    await setLang('es')
    const page = mount(<Login />)
    expect(buttons(page)).toEqual(['Iniciar sesión con Google'])
  })

  it('CA-052 control: with the flag unset the upstream break-glass admin passkey is still there', async () => {
    vi.stubEnv('VITE_MIKOGYM', '')
    vi.resetModules()
    const { default: Login } = await import('../views/Login.jsx')
    const { setLang } = await import('../lib/i18n.js')
    await setLang('en')
    const page = mount(<Login />)
    expect(buttons(page)).toEqual(['Sign in with Google', 'Admin? Use your passkey'])
  })
})
