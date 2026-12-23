import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deliveryPin, rememberedPin, rememberPin, subscribe } from '@/ui/PinCheck/remembered'

/** The PIN code the shop gives delivery dates for: one everywhere, the one checked last in this browser. */

const KEY = 'stitchford_pin'

/** A browser whose storage can be shut, as some keep it. */
function browser() {
  const kept = new Map<string, string>()
  const listeners = new Set<() => void>()
  const state = { shut: false }
  const refuse = () => {
    if (state.shut) throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => {
        refuse()
        return kept.get(key) ?? null
      },
      setItem: (key: string, value: string) => {
        refuse()
        kept.set(key, value)
      },
    },
    addEventListener: (type: string, listener: () => void) => type === 'storage' && listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  })
  return { kept, state, otherTab: (pin: string) => (kept.set(KEY, pin), listeners.forEach((listener) => listener())) }
}

describe('the PIN code to give delivery dates for', () => {
  it('is the one checked last in this browser, else the one of the customer’s saved address', () => {
    expect(deliveryPin('781001', '400050')).toBe('781001')
    expect(deliveryPin('781001', null)).toBe('781001')
    expect(deliveryPin(null, '400050')).toBe('400050')
    expect(deliveryPin(null, null)).toBeNull()
    // A saved address of an older kind without a proper PIN code gives none.
    expect(deliveryPin(null, '4000')).toBeNull()
    // Not known until the browser has been asked, so nothing is looked up for the saved address meanwhile.
    expect(deliveryPin(undefined, '400050')).toBeUndefined()
  })
})

describe('the PIN code checked last', () => {
  let here: ReturnType<typeof browser>
  beforeEach(() => {
    here = browser()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is kept in this browser, and every part of the page learns of it, as does another tab', () => {
    const told = vi.fn()
    const stop = subscribe(told)
    expect(rememberedPin()).toBeNull()
    rememberPin('781001')
    expect(here.kept.get(KEY)).toBe('781001')
    expect(rememberedPin()).toBe('781001')
    expect(told).toHaveBeenCalledTimes(1)
    here.otherTab('560001')
    expect(told).toHaveBeenCalledTimes(2)
    expect(rememberedPin()).toBe('560001')
    stop()
    rememberPin('110017')
    here.otherTab('560001')
    expect(told).toHaveBeenCalledTimes(2)
  })

  it('is none when what is stored is no PIN code', () => {
    here.kept.set(KEY, 'near the station')
    expect(rememberedPin()).toBeNull()
  })

  it('lasts for the visit where the browser stores nothing', () => {
    here.state.shut = true
    expect(rememberedPin()).toBeNull()
    rememberPin('781001')
    expect(rememberedPin()).toBe('781001')
    here.state.shut = false
    rememberPin('400050')
    expect(rememberedPin()).toBe('400050')
    expect(here.kept.get(KEY)).toBe('400050')
  })
})
