// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.__APP_VERSION__ ??= 'test'

/* RF-008 P4: the About page footer of the mikogym build. Mocks follow views/Settings.passkeys.test.jsx and views/Settings.push.test.jsx, which stay untouched. */
const mocks = vi.hoisted(() => {
  const state = { S: null, user: null, sync: null, config: null, navigated: [], sheets: [], kept: [], page: null }
  state.enablePush = vi.fn(async () => {})
  state.syncPush = vi.fn(async () => true)
  state.api = vi.fn(async path => path === '/api/account/passkeys' ? { passkeys: [], password: false, lastWayIn: true } : {})
  state.snapshot = () => ({
    S: state.S, user: state.user, sync: state.sync, config: state.config, coachLocal: null,
    update: vi.fn(), replaceState: vi.fn(), setUser: vi.fn(), pullState: vi.fn(), pushState: vi.fn(), resetDemo: vi.fn(),
    syncNow: vi.fn(), unsyncedChanges: () => ({ owed: false, count: 0 }), keptChanges: async () => state.kept,
    disconnectServer: vi.fn(), signOut: vi.fn(), signOutAll: vi.fn(), adoptProfile: vi.fn(),
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: vi.fn(), openSheet: vi.fn() })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  useParams: () => ({ page: mocks.page }),
  useLocation: () => ({ state: null, key: 'k' }),
  Navigate: ({ to }) => { mocks.navigated.push(to); return null },
}))
vi.mock('../lib/api.js', () => ({
  api: (...a) => mocks.api(...a), webauthnOK: () => true, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), IS_ANDROID: false,
  passkeyAssertion: vi.fn(), passwordLogin: vi.fn(), passwordRegister: vi.fn(), passwordResetRedeem: vi.fn(), createPasskey: vi.fn(),
}))
vi.mock('../lib/push.js', () => ({
  pushSupported: () => true, enablePush: (...a) => mocks.enablePush(...a), disablePush: vi.fn(), sendTestPush: vi.fn(),
  syncPushSubscription: (...a) => mocks.syncPush(...a),
}))
vi.mock('../lib/wakelock.js', () => ({ wakeLockSupported: () => false }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false, isAndroid: () => Promise.resolve(false), shareExport: vi.fn(), syncReminder: vi.fn() }))
vi.mock('../views/MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), confirmSheet: vi.fn(), importFromApp: vi.fn(),
  importFromHevy: vi.fn(), equipmentProfileSheet: vi.fn(), menuSheet: vi.fn(), askAddDeviceData: vi.fn(),
}))

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const section = (page, title) => [...page.querySelectorAll('.sect')].find(s => s.querySelector('.sect-t')?.textContent === title)
const titles = el => [...el.querySelectorAll('.lrow-t')].map(t => t.textContent)

const settings = async () => (await import('../views/Settings.jsx')).default
const SOURCE = 'https://example.test/mikogym'
const footer = host => host.querySelector('.sp-version')
const links = host => [...footer(host).querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')])
// Everything of the footer that is not the version line, the source link or the NOTICE href.
const attribution = host => footer(host).textContent.split('Source code')[1]

beforeEach(async () => {
  mocks.S = { unit: 'kg', restSec: 90, restPauseSec: 15, sound: false, effort: 'none', gifSize: 'full', workouts: [], routines: [], exWeights: {} }
  mocks.user = { id: 'u1', name: 'andi' }
  mocks.sync = { status: 'ok', offline: false, pending: false, auth: false, lastError: null, lastSynced: Date.now(), server: null }
  mocks.config = { oidc: { label: 'Google', only: true }, allow_guest: false, default_lang: 'es' }
  mocks.page = null
  const { setLang } = await import('../lib/i18n.js')
  await setLang('en')
})
afterEach(() => {
  act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
  vi.unstubAllEnvs()
})

async function upstreamFooter() {
  vi.stubEnv('VITE_MIKOGYM', '')
  vi.resetModules()
  const Settings = await settings()
  const page = mount(<Settings page="about" />)
  await settle()
  return page
}

describe('RF-008 P4 footer, mikogym build', () => {
  it('CA-056 the Settings footer links to the mikogym repository source (VITE_SOURCE_URL)', async () => {
    vi.stubEnv('VITE_SOURCE_URL', SOURCE)
    const Settings = await withFlag(settings)
    const page = mount(<Settings page="about" />)
    await settle()
    expect(links(page)[0]).toEqual(['Source code', SOURCE])
    expect(links(page).map(([, href]) => href)).not.toContain('https://github.com/DuarteSantos8/openGym')
  })

  it('CA-056 the Gym visual attribution text is identical to upstream and links to NOTICE.md', async () => {
    vi.stubEnv('VITE_SOURCE_URL', SOURCE)
    const up = await upstreamFooter()
    const upText = attribution(up)
    const upLinks = links(up)
    expect(upLinks.map(([text]) => text)).toEqual(['Source code', 'Gym visual', 'NOTICE.md'])

    vi.stubEnv('VITE_SOURCE_URL', SOURCE)
    const Settings = await withFlag(settings)
    const page = mount(<Settings page="about" />)
    await settle()
    expect(attribution(page)).toBe(upText)
    expect(upText).toContain('Exercise media © Aliaksandr Makatserchyk, Gym visual, gymvisual.com.')
    const mk = links(page)
    expect(mk[1]).toEqual(upLinks[1])
    expect(mk[2]).toEqual(['NOTICE.md', SOURCE + '/blob/main/NOTICE.md'])
  })

  it('CA-056 with VITE_SOURCE_URL unset no link points at the upstream repository and the words stay', async () => {
    vi.stubEnv('VITE_SOURCE_URL', '')
    const Settings = await withFlag(settings)
    const page = mount(<Settings page="about" />)
    await settle()
    expect(links(page).map(([, href]) => href).join(' ')).not.toContain('DuarteSantos8/openGym')
    expect(footer(page).textContent).toContain('Source code')
  })

  it('CA-056 control: with the flag unset the footer is upstream\'s', async () => {
    const page = await upstreamFooter()
    expect(links(page)[0]).toEqual(['Source code', 'https://github.com/DuarteSantos8/openGym'])
    expect(links(page)[2][1]).toBe('https://github.com/DuarteSantos8/openGym/blob/main/NOTICE.md')
  })
})
