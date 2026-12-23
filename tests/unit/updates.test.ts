import { createElement as h, Fragment, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { customersTold, customerTold, deliveryMobileHint, refundTold, trackingNumberNote, updatesPhrase, type Reach } from '@/lib/updates'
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

  it('is where a refund goes and when to expect it, unless it may be handed over in cash', () => {
    for (const byHand of [null, 'transfer'] as const) expect(refundTold(email, byHand)).toBe('A message is queued for the customer, with the amount, where it will be paid and when to expect it.')
    expect(refundTold(email, 'cash')).toBe('A message is queued for the customer, with the amount and how it is paid.')
  })

  it('or to tell them by phone, and what to give them', () => {
    expect(customerTold(none, ['the reason'])).toBe('This order has no email address. Please tell the customer by phone.')
    expect(customerTold(none, ['the GST invoice'], ['the tracking number', 'the delivery code'])).toBe('This order has no email address. Please give the customer the tracking number and the delivery code by phone.')
    expect(customerTold(none, ['the reference number'], ['the reference number'], 'complaint')).toBe('This complaint has no email address. Please give the customer the reference number by phone.')
    expect(customerTold(none, [], [], 'customer')).toBe('This customer has no email address. Please tell them by phone.')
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

describe('the tracking number, before the courier has the parcel', () => {
  it('is sent, or only shown with the order while no message reaches the customer', () => {
    expect(trackingNumberNote({ email: true, mobile: null }, 'Delhivery')).toBe('We will send your tracking number as soon as Delhivery collects your parcel.')
    expect(trackingNumberNote({ email: false, mobile: null }, 'Delhivery')).toBe('Your tracking number will be shown here as soon as Delhivery collects your parcel.')
  })
})

describe('the delivery code', () => {
  const mobile = '98200 41873'
  const both: Reach = { email: true, mobile: 'by SMS' }
  const email: Reach = { email: true, mobile: null }
  const none: Reach = { email: false, mobile: null }
  const of = (words: Partial<Parameters<typeof deliveryCodeWords>[0]>) => text(deliveryCodeWords({ kind: 'shop', code: null, reach: both, mobile, again: true, ...words }))

  it('is said to be where it was sent', () => {
    expect(of({})).toBe('We have sent a delivery code to 98200 41873. Please share it with the courier only when your parcel arrives.')
    expect(of({ mobile: '873', ending: true })).toContain('to the mobile number ending 873.')
    expect(of({ reach: email })).toBe('We have sent a delivery code by email. Please share it with the courier only when your parcel arrives.')
    expect(of({ code: '4821' })).toContain('We will also send it to 98200 41873 on the day of delivery.')
    expect(of({ code: '4821', reach: email })).toBe(
      'Your delivery code is 4821. Please share it with the courier only when your parcel arrives. We will also send it by email on the day of delivery.',
    )
  })

  it('is given by phone when no message reaches the customer', () => {
    expect(of({ reach: none })).toBe('Customer care will give you a delivery code by phone. Please share it with the courier only when your parcel arrives.')
    expect(of({ code: '4821', reach: none })).toBe('Your delivery code is 4821. Please share it with the courier only when your parcel arrives.')
  })

  it('is not said to come again while the message on the day of delivery is switched off', () => {
    for (const reach of [both, email]) {
      expect(of({ code: '4821', reach, again: false })).toBe('Your delivery code is 4821. Please share it with the courier only when your parcel arrives.')
    }
  })

  it('from the courier comes to the mobile number, whatever the shop sends', () => {
    expect(of({ kind: 'courier', reach: none })).toBe('The courier may send a delivery code to 98200 41873. Please share it only when your parcel arrives.')
    expect(of({ kind: 'none' })).toBe('')
  })
})
