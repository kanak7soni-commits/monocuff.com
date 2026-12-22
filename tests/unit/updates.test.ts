import { createElement as h, Fragment, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { customersTold, customerTold, deliveryMobileHint, updatesPhrase } from '@/lib/updates'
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

describe('what staff are told of a customer’s messages', () => {
  const email = { email: true, mobile: null }
  const none = { email: false, mobile: null }

  it('is that one is queued, wherever it goes', () => {
    expect(customerTold(email)).toBe('A message is queued for the customer.')
    expect(customerTold({ email: false, mobile: 'by SMS' }, ['the reason'], ['the reason'])).toBe('A message is queued for the customer, with the reason.')
    expect(customerTold(email, ['the tracking number', 'the delivery code', 'the GST invoice'])).toBe('A message is queued for the customer, with the tracking number, the delivery code and the GST invoice.')
  })

  it('or to tell them by phone, and what to give them', () => {
    expect(customerTold(none, ['the reason'])).toBe('This order has no email address. Please tell the customer by phone.')
    expect(customerTold(none, ['the GST invoice'], ['the tracking number', 'the delivery code'])).toBe('This order has no email address. Please give the customer the tracking number and the delivery code by phone.')
  })

  it('of several orders names those to tell by phone', () => {
    const facts = ['the tracking number', 'the delivery code']
    expect(customersTold(3, [], facts)).toBe('A message is queued for each customer.')
    expect(customersTold(1, [], facts)).toBe('A message is queued for the customer.')
    expect(customersTold(1, ['SF-0421'], [])).toBe('Order SF-0421 has no email address. Please tell the customer by phone.')
    expect(customersTold(2, ['SF-0421'], facts)).toBe('Order SF-0421 has no email address. Please give the customer the tracking number and the delivery code by phone. A message is queued for the other customer.')
    expect(customersTold(5, ['SF-0421', 'SF-0423'], ['the tracking number'])).toBe(
      'Orders SF-0421 and SF-0423 have no email address. Please give these customers the tracking number by phone. A message is queued for each of the other customers.',
    )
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

  it('from the courier comes to the mobile number, whatever the shop sends', () => {
    expect(text(deliveryCodeWords({ kind: 'courier', code: null, mobile, byEmail: true }))).toBe('The courier may send a delivery code to 98200 41873. Please share it only when your parcel arrives.')
    expect(deliveryCodeWords({ kind: 'none', code: null, mobile, byEmail: true })).toBeNull()
  })
})
