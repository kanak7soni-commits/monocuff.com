import { createElement as h, Fragment, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { deliveryMobileHint, updatesPhrase } from '@/lib/updates'
import { deliveryCodeWords } from '@/ui/ParcelWords'

/*
 * Where a customer is told to look for a message (src/lib/updates.ts, src/ui/ParcelWords). Which
 * channels carry one is src/server/senders/updates.ts, tested with a database in only-emails.test.ts.
 */

const text = (words: ReactNode) => renderToStaticMarkup(h(Fragment, null, words)).replace(/<[^>]+>/g, '')

describe('how updates reach a customer', () => {
  it('names the ways that carry them, and none that does not', () => {
    expect(updatesPhrase('by SMS', true)).toBe('by SMS and email')
    expect(updatesPhrase('on WhatsApp', true)).toBe('on WhatsApp and by email')
    expect(updatesPhrase('by SMS', false)).toBe('by SMS')
    expect(updatesPhrase('on WhatsApp', false)).toBe('on WhatsApp')
    expect(updatesPhrase(null, true)).toBe('by email')
    expect(updatesPhrase(null, false)).toBeNull()
  })

  it('says what a mobile number is asked for', () => {
    expect(deliveryMobileHint({ updates: true, codeUsed: true })).toBe('For delivery updates and your delivery code')
    expect(deliveryMobileHint({ updates: true, codeUsed: false })).toBe('For delivery updates')
    expect(deliveryMobileHint({ updates: false, codeUsed: true })).toBe('For the courier to call you about your delivery')
  })
})

describe('the delivery code', () => {
  const mobile = '98200 41873'

  it('is said to be where it was sent', () => {
    expect(text(deliveryCodeWords({ kind: 'shop', code: null, mobile }))).toBe('We have sent a delivery code to 98200 41873. Please share it with the courier only when your parcel arrives.')
    expect(text(deliveryCodeWords({ kind: 'shop', code: null, mobile: '873', ending: true }))).toContain('to the mobile number ending 873.')
    expect(text(deliveryCodeWords({ kind: 'shop', code: null, mobile, byEmail: true }))).toBe('We have sent a delivery code by email. Please share it with the courier only when your parcel arrives.')
    expect(text(deliveryCodeWords({ kind: 'shop', code: '4821', mobile }))).toContain('We will also send it to 98200 41873 on the day of delivery.')
    expect(text(deliveryCodeWords({ kind: 'shop', code: '4821', mobile, byEmail: true }))).toBe(
      'Your delivery code is 4821. Please share it with the courier only when your parcel arrives. We will also send it by email on the day of delivery.',
    )
  })

  it('is not said to come again while the message on the day of delivery is switched off', () => {
    for (const byEmail of [false, true]) {
      expect(text(deliveryCodeWords({ kind: 'shop', code: '4821', mobile, byEmail, again: false }))).toBe('Your delivery code is 4821. Please share it with the courier only when your parcel arrives.')
    }
  })

  it('from the courier comes to the mobile number, whatever the shop sends', () => {
    expect(text(deliveryCodeWords({ kind: 'courier', code: null, mobile, byEmail: true }))).toBe('The courier may send a delivery code to 98200 41873. Please share it only when your parcel arrives.')
    expect(deliveryCodeWords({ kind: 'none', code: null, mobile, byEmail: true })).toBeNull()
  })
})
