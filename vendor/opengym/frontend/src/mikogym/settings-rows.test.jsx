// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.__APP_VERSION__ ??= 'test'

/* RF-007 P2 / RF-008 P5, P6: Settings in the mikogym build hides every row whose endpoint the server
   does not have (passkeys, provider link, device code, pair the mobile app) and the push switch.
   Mocks follow views/Settings.passkeys.test.jsx and views/Settings.push.test.jsx, which stay untouched. */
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

beforeEach(async () => {
  mocks.S = { unit: 'kg', restSec: 90, restPauseSec: 15, sound: false, effort: 'none', gifSize: 'full', workouts: [], routines: [], exWeights: {} }
  mocks.user = { id: 'u1', name: 'andi' }
  mocks.sync = { status: 'ok', offline: false, pending: false, auth: false, lastError: null, lastSynced: Date.now(), server: null }
  mocks.config = { oidc: { label: 'Google', only: true }, allow_guest: false, default_lang: 'es' }
  mocks.navigated.length = 0
  mocks.page = null
  mocks.enablePush.mockClear()
  mocks.syncPush.mockClear()
  mocks.api.mockClear()
  const { setLang } = await import('../lib/i18n.js')
  await setLang('en')
})
afterEach(() => {
  act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
  vi.unstubAllEnvs()
  vi.doUnmock('../views/settings-pages.js')
})

describe('RF-007 P2 account settings, mikogym build', () => {
  it('CA-050 the account page shows no Passkeys, Sign in with provider, device code or Pair the mobile app row', async () => {
    const Settings = await withFlag(settings)
    const { isMikogym } = await import('./flag.js')
    expect(isMikogym()).toBe(true) // control: the flag is on inside the test
    const page = mount(<Settings page="account" />)
    await settle()
    const rows = titles(section(page, 'Account'))
    for (const gone of ['Passkeys', 'Sign in with Google', 'Add another device', 'Pair the mobile app']) expect(rows).not.toContain(gone)
  })

  it('CA-050 Sign out and Sign out everywhere remain', async () => {
    const Settings = await withFlag(settings)
    const page = mount(<Settings page="account" />)
    await settle()
    expect(titles(section(page, 'Account'))).toEqual(expect.arrayContaining(['Sign out', 'Sign out everywhere']))
  })

  it('CA-050 control: with the flag unset the upstream account page still has those four rows', async () => {
    vi.stubEnv('VITE_MIKOGYM', '')
    vi.resetModules()
    const Settings = await settings()
    const page = mount(<Settings page="account" />)
    await settle()
    expect(titles(section(page, 'Account'))).toEqual(expect.arrayContaining(['Passkeys', 'Sign in with Google', 'Add another device', 'Pair the mobile app']))
  })
})

describe('RF-008 P5 push, mikogym build', () => {
  it('RF-008 P5 the reminders page is not reachable: /settings/reminders goes back to /settings and nothing asks the push server', async () => {
    const { SettingsRoute } = await withFlag(() => import('../views/Settings.jsx'))
    const { pageVisible } = await import('../views/settings-pages.js')
    expect(pageVisible('reminders', { user: { id: 'u1' }, mobile: false })).toBe(false)
    mocks.page = 'reminders'
    const page = mount(<SettingsRoute />)
    await settle()
    expect(mocks.navigated).toEqual(['/settings'])
    expect(page.textContent).not.toContain('Push notifications')
    expect(mocks.syncPush).not.toHaveBeenCalled()
    expect(mocks.enablePush).not.toHaveBeenCalled()
  })

  it('RF-008 P5 the reminders page shows no push switch even if the page were shown, so enablePush is never reachable', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_MIKOGYM', '1')
    vi.doMock('../views/settings-pages.js', async orig => ({ ...(await orig()), pageVisible: () => true }))
    const Settings = await settings()
    const page = mount(<Settings page="reminders" />)
    await settle()
    expect(mocks.navigated).toEqual([])
    expect(titles(page)).not.toContain('Push notifications')
    expect(page.querySelectorAll('[role=switch], input[type=checkbox]').length).toBe(0)
    expect(mocks.syncPush).not.toHaveBeenCalled()
    expect(mocks.enablePush).not.toHaveBeenCalled()
  })

  it('RF-008 P5 control: with the flag unset the upstream reminders page has the push switch', async () => {
    vi.stubEnv('VITE_MIKOGYM', '')
    vi.resetModules()
    const Settings = await settings()
    const page = mount(<Settings page="reminders" />)
    await settle()
    expect(titles(page)).toContain('Push notifications')
  })

  it('RF-008 P5 search finds nothing on the reminders page in the mikogym build', async () => {
    await withFlag(settings)
    const { searchSettings } = await import('../views/settings-pages.js')
    const ctx = { user: { id: 'u1' }, mobile: false, pushOK: true }
    expect(searchSettings('push', ctx).filter(h => h.page === 'reminders')).toEqual([])
    expect(searchSettings('reminders', ctx).filter(h => h.page === 'reminders')).toEqual([])
  })
})
