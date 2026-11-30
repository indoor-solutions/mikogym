// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withFlag } from './with-flag.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* RF-008 / CA-050: watch apps are out of scope (SRS RF-007) and the server has no /api/watch/*: the mikogym
   build never offers the Zepp page and never probes /api/watch/links from Settings → Modules. Flag unset:
   upstream behaviour, unchanged (control). */
const mocks = vi.hoisted(() => {
  const state = { user: null }
  state.relayLinks = vi.fn(async () => [])
  state.api = vi.fn(async () => ({ connections: [] }))
  state.snapshot = () => ({
    S: { unit: 'kg', workouts: [] }, user: state.user, config: null, coachLocal: null, update: vi.fn(),
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore }
})
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: (...a) => mocks.api(...a) }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false }))
vi.mock('../lib/health-sync.js', () => ({ loadHealth: async () => null }))
vi.mock('../lib/watch-relay.js', () => ({ relayLinks: (...a) => mocks.relayLinks(...a) }))

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })

describe('RF-008 Zepp page (CA-050)', () => {
  it('CA-050 the mikogym build has no Zepp page, signed in or on the phone app, and no root row for it', async () => {
    const { pageVisible, onRoot } = await withFlag(() => import('../views/settings-pages.js'))
    expect(pageVisible('zepp', { user: { id: 'u' }, mobile: false })).toBe(false)
    expect(pageVisible('zepp', { mobile: true })).toBe(false)
    expect(onRoot('zepp', { user: { id: 'u' } })).toBe(false)
  })

  it('CA-050 control: flag unset, the Zepp page is visible signed in (upstream unchanged)', async () => {
    const { pageVisible } = await import('../views/settings-pages.js')
    expect(pageVisible('zepp', { user: { id: 'u' }, mobile: false })).toBe(true)
  })
})

describe('RF-008 Modules watch probe (CA-050)', () => {
  let host, root
  beforeEach(() => {
    localStorage.clear()
    mocks.user = { id: 'u' }
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove() })

  const mountModules = async Page => {
    await act(async () => { root.render(<Page />) })
    await act(async () => { await Promise.resolve() })
  }

  it('CA-050 the mikogym Modules page never reads /api/watch/links', async () => {
    const { default: ModulesPage } = await withFlag(() => import('../views/Modules.jsx'))
    await mountModules(ModulesPage)
    expect(mocks.relayLinks).not.toHaveBeenCalled()
  })

  it('CA-050 control: flag unset, signed in, the Modules page still probes the watch links (upstream unchanged)', async () => {
    const { default: ModulesPage } = await import('../views/Modules.jsx')
    await mountModules(ModulesPage)
    expect(mocks.relayLinks).toHaveBeenCalled()
  })
})
