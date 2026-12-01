// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* RF-008 / CA-050: the server has no /api/push/* and no /api/activity, so the mikogym build never calls them:
   the boot push re-sync (App.jsx), the rest-timer push and its cancel (store/useUI.js) and the live-presence
   heartbeat (views/Workout.jsx). Flag unset: upstream behaviour, unchanged (control). */
const mocks = vi.hoisted(() => ({ api: vi.fn(), beacon: vi.fn(), syncPush: vi.fn() }))
vi.mock('../lib/sound.js', () => ({
  setPlayOnSilent: vi.fn(), setVibrate: vi.fn(), setAlarmBuzzer: vi.fn(), setNativeBuzzer: vi.fn(),
  beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn(),
}))
vi.mock('../lib/api.js', async importOriginal => ({
  ...await importOriginal(), api: (...a) => mocks.api(...a), beacon: (...a) => mocks.beacon(...a),
}))
vi.mock('../lib/push.js', async importOriginal => ({
  ...await importOriginal(), syncPushSubscription: (...a) => mocks.syncPush(...a),
}))

const paths = () => [...mocks.api.mock.calls.map(([p]) => p), ...mocks.beacon.mock.calls.map(([p]) => p)]
const hit = prefix => paths().filter(p => p.startsWith(prefix))

beforeEach(() => {
  mocks.api.mockReset().mockImplementation(() => Promise.resolve({}))
  mocks.beacon.mockReset()
  mocks.syncPush.mockReset().mockImplementation(() => Promise.resolve(true))
  localStorage.clear()
})
afterEach(() => { vi.unstubAllEnvs() })

describe('RF-008 rest-timer push (CA-050)', () => {
  const run = async load => {
    const { useUI, useStore } = await load()
    useStore.setState({ user: { id: 'u1' } })
    useUI.getState().startRest(90, 1)
    useUI.getState().pauseRest()
    useUI.getState().stopRest()
    return useUI
  }
  const loadFresh = flagOn => flagOn
    ? withFlag({ useUI: () => import('../store/useUI.js'), useStore: () => import('../store/useStore.js') })
        .then(m => ({ useUI: m.useUI.useUI, useStore: m.useStore.useStore }))
    : Promise.all([import('../store/useUI.js'), import('../store/useStore.js')]).then(([u, s]) => ({ useUI: u.useUI, useStore: s.useStore }))

  it('CA-050 the mikogym build books and cancels no rest-timer push', async () => {
    await run(() => loadFresh(true))
    expect(hit('/api/push')).toEqual([])
  })

  it('CA-050 control: flag unset, a signed-in rest books and cancels the push (upstream unchanged)', async () => {
    await run(() => loadFresh(false))
    expect(hit('/api/push/rest-timer')).toContain('/api/push/rest-timer')
    expect(hit('/api/push/rest-timer/cancel').length).toBeGreaterThan(0)
  })
})

describe('RF-008 App boot and workout heartbeat (CA-050)', () => {
  let host, root
  beforeEach(() => {
    window.location.hash = '#/workout'
    window.scrollTo = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove() })

  const boot = async loaders => {
    const m = await loaders()
    const { useStore } = m.store
    const S = structuredClone(m.store.DEF)
    S.sound = false
    S.active = { id: 'test', name: 'Test', start: Date.now(), cur: 0, entries: [
      { id: '1001', target: { mode: 'reps' }, sets: [{ w: 10, r: 5, done: false }] },
    ] }
    useStore.setState({ S, user: { id: 'u1' }, ready: true, boot: vi.fn() })
    await act(async () => root.render(<m.app.default />))
    await act(async () => { await Promise.resolve() })
  }
  const stores = () => ({ store: () => import('../store/useStore.js'), app: () => import('../App.jsx') })
  const flagged = () => withFlag(stores())
  const plain = async () => ({ store: await import('../store/useStore.js'), app: await import('../App.jsx') })

  it('CA-050 the mikogym build neither re-syncs the push subscription at boot nor posts /api/activity', async () => {
    await boot(flagged)
    expect(mocks.syncPush).not.toHaveBeenCalled()
    expect(hit('/api/activity')).toEqual([])
  })

  it('CA-050 control: flag unset, signed in, boot re-syncs the push subscription and the workout posts /api/activity (upstream unchanged)', async () => {
    await boot(plain)
    expect(mocks.syncPush).toHaveBeenCalled()
    expect(hit('/api/activity').length).toBeGreaterThan(0)
  })

  it('CA-050 the mikogym build starts no watch relay at boot: no /api/watch/* call', async () => {
    await boot(flagged)
    expect(hit('/api/watch')).toEqual([])
  })

  it('CA-050 control: flag unset, signed in, boot starts the watch relay and reaches /api/watch/events (upstream unchanged)', async () => {
    await boot(plain)
    expect(hit('/api/watch/events').length).toBeGreaterThan(0)
  })
})
