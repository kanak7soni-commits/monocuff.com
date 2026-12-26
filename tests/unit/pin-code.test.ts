import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinCodeTyped, placeFor } from '@/lib/pin-code'
import { deliveryPin, rememberedPin, rememberPin, subscribe } from '@/ui/PinCheck/remembered'

vi.mock('@/app/actions/account', () => ({ deleteAddressAction: vi.fn(), saveAddressAction: vi.fn(), setDefaultAddressAction: vi.fn() }))
vi.mock('@/app/actions/checkout', () => ({ checkPinAction: vi.fn() }))
vi.mock('@/app/actions/track', () => ({ cancelTrackedOrderAction: vi.fn(), trackOrderAction: vi.fn() }))

const { AddressFields, EMPTY_ADDRESS } = await import('@/app/(checkout)/checkout/AddressFields')
const { AddressBook } = await import('@/app/(shop)/account/addresses/AddressBook')
const { TrackForm } = await import('@/app/(shop)/track/TrackForm')

/**
 * PIN codes as customers write them in a field, and the one the shop gives delivery dates for: the same
 * everywhere, the one checked last in this browser.
 */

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

describe('a PIN code typed, pasted or filled in', () => {
  it('is its six digits, however it is spaced', () => {
    for (const written of ['400050', '400 050', ' 400050 ', '400-050', '4 0 0 0 5 0', 'PIN 400050', '4000501']) expect(pinCodeTyped(written), written).toBe('400050')
    expect(pinCodeTyped('4000')).toBe('4000')
  })

  it('reaches the page whole: neither its field nor one for a mobile number is cut short by the browser', () => {
    const address = h(AddressFields, { idPrefix: 'co', errorKey: 'address', value: EMPTY_ADDRESS, onChange() {}, onPinInput() {}, onPinBlur() {}, lookup: { pin: null, info: null, checking: false, error: null }, errors: {} })
    const book = h(AddressBook, { initial: [], defaults: { fullName: '', mobile: '' }, max: 10, mobileHint: '', collected: true })
    const track = h(TrackForm, { intro: '', phone: '', phoneHref: '', whatsappHref: null })
    const fields = [address, book, track].flatMap((form) => renderToStaticMarkup(form).match(/<input[^>]+(?:postal-code|tel-national)[^>]*>/g) ?? [])
    expect(fields).toHaveLength(4)
    for (const field of fields) expect(field).not.toMatch(/maxlength/i)
  })
})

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

describe('the city and state a PIN code brings', () => {
  const found = { city: 'Rajkot', stateCode: '24' }
  const blank = { city: '', stateCode: '' }

  it('fill an address that has none, and take the place of those of the PIN code before', () => {
    expect(placeFor(found, blank, blank)).toEqual(found)
    const mumbai = { city: 'Mumbai', stateCode: '27' }
    expect(placeFor(found, mumbai, mumbai)).toEqual(found)
  })

  it('leave what has been given since the PIN code was typed', () => {
    expect(placeFor(found, blank, { city: 'Gondal', stateCode: '' })).toEqual({ city: 'Gondal', stateCode: '24' })
    expect(placeFor(found, { city: 'Mumbai', stateCode: '27' }, { city: 'Gondal', stateCode: '24' })).toEqual({ city: 'Gondal', stateCode: '24' })
  })

  it('put the state right: no order is taken for another than the PIN code’s, as an address kept since before Telangana names', () => {
    const hyderabad = { city: 'Hyderabad', stateCode: '36' }
    expect(placeFor(hyderabad, blank, { city: 'Secunderabad', stateCode: '37' })).toEqual({ city: 'Secunderabad', stateCode: '36' })
    expect(placeFor(hyderabad, { city: 'Hyderabad', stateCode: '37' }, { city: 'Hyderabad', stateCode: '37' })).toEqual(hyderabad)
  })

  it('leave the address as it is where the lookup knows neither', () => {
    const mumbai = { city: 'Mumbai', stateCode: '27' }
    expect(placeFor({}, mumbai, mumbai)).toEqual(mumbai)
  })
})
