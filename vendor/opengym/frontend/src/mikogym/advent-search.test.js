import { afterEach, describe, expect, it, vi } from 'vitest'
import { SEARCH } from '../views/settings-pages.js'

// V-002: in December the Seasonal themes page shows an "Advent calendar" row (Settings.jsx), but
// the settings search had no entry for it, so upstream's "every row on a page is in the search"
// test failed every December. Not gated: an upstream bug fix, approved by the owner.
const advent = () => SEARCH.find(e => e.page === 'themes' && e.title === 'Advent calendar')

describe('V-002 the Advent calendar row is in the settings search', () => {
  afterEach(() => { vi.useRealTimers() })

  it('V-002 the themes page has a search entry titled Advent calendar', () => {
    expect(advent()).toBeDefined()
  })

  it('V-002 the entry is offered in December, when the row is shown', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 10, 12))
    expect(advent()?.when?.({})).toBe(true)
  })

  it('V-002 the entry is not offered outside December, when the row is hidden', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 15, 12))
    expect(advent()?.when?.({})).toBe(false)
  })
})
