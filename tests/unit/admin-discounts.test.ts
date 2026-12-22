/** Discounts as the office types them (src/lib/admin-discounts.ts): what is accepted, what is refused and why, dates in India, states, and the worked example. */

import { describe, expect, it } from 'vitest'
import {
  DISCOUNT_TYPES,
  discountDates,
  discountEffect,
  discountState,
  discountToForm,
  istMoment,
  namesItems,
  NEW_DISCOUNT,
  readDiscount,
  type DiscountFormValue,
  type DiscountProduct,
  type DiscountTerms,
} from '@/lib/admin-discounts'
import { discountLabel } from '@/lib/discounts'
import { rupees } from '@/lib/money'
import { voiceProblems } from '../voice'

const form = (over: Partial<DiscountFormValue>): DiscountFormValue => ({ ...NEW_DISCOUNT, ...over })
const code = (over: Partial<DiscountFormValue> = {}) => form({ kind: 'code', code: 'WELCOME10', percent: '10', ...over })
const offer = (over: Partial<DiscountFormValue> = {}) => form({ kind: 'offer', type: 'bundle', quantity: '2', price: '1,799', ...over })

function terms(value: DiscountFormValue): DiscountTerms {
  const read = readDiscount(value)
  if (!read.ok) throw new Error(JSON.stringify(read.errors))
  return read.terms
}

function errors(value: unknown) {
  const read = readDiscount(value)
  return read.ok ? {} : read.errors
}

describe('a discount as typed', () => {
  it('reads each kind of saving', () => {
    expect(terms(code({ code: 'welcome 10', cap: '200' })).rule).toEqual({ type: 'percent', percent: 10, cap: rupees(200) })
    expect(terms(code({ code: 'welcome 10' })).code).toBe('WELCOME10')
    expect(terms(code({ type: 'amount', amount: '₹200', minimumGoods: '1,999' }))).toMatchObject({ rule: { type: 'amount', amount: rupees(200) }, minimumGoods: rupees(1_999) })
    expect(terms(offer()).rule).toEqual({ type: 'bundle', quantity: 2, price: rupees(1_799) })
    expect(terms(offer({ type: 'multibuy', quantity: '3', percent: '10' })).rule).toEqual({ type: 'multibuy', quantity: 3, percent: 10 })
  })

  it('ignores what another choice left in the form', () => {
    // An offer applies to every bag: who and how often are asked of a code only.
    const read = terms(offer({ code: 'LEFTOVER', firstOrderOnly: true, totalLimit: '5', customerLimit: 'abc', percent: 'abc', cap: 'abc' }))
    expect(read).toMatchObject({ kind: 'offer', code: null, firstOrderOnly: false, totalLimit: null, customerLimit: null })
    // Categories chosen and then "All categories": every category, now and later.
    expect(terms(offer({ everyCategory: true, categoryIds: [1, 2] })).categoryIds).toEqual([])
    expect(terms(offer({ everyCategory: false, categoryIds: [3, 1, 3] })).categoryIds).toEqual([1, 3])
  })

  it('says what is wrong with each field, in plain words', () => {
    expect(errors(code({ code: 'AB' })).code).toBe('Enter a code of 3 to 20 letters and numbers, for example WELCOME10.')
    expect(errors(code({ code: 'SAVE-10' })).code).toMatch(/letters and numbers/)
    for (const percent of ['', '0', '91', '10.5', '7,5', 'ten']) expect(errors(code({ percent })).percent).toBe('Enter a whole percentage from 1 to 90.')
    expect(errors(code({ cap: 'lots' })).cap).toMatch(/or leave this field blank/)
    expect(errors(offer({ quantity: '1' })).quantity).toBe('Enter a number of items from 2 to 10.')
    expect(errors(offer({ price: '' })).price).toMatch(/for example 1,799/)
    expect(errors(offer({ goods: '' })).goods).toMatch(/for example shirts/)
    expect(errors(offer({ goods: 'Shirts' })).goods).toBe('Use lower case, as in a sentence: shirts.')
    expect(errors(offer({ goods: 'T-shirts' })).goods).toBeUndefined()
    expect(errors(offer({ goods: 'shirts!' })).goods).toBeDefined()
    expect(errors(offer({ everyCategory: false })).categoryIds).toBe('Choose at least one category.')
    expect(errors(code({ totalLimit: '0' })).totalLimit).toMatch(/whole number/)
    expect(errors(null).kind).toBeDefined()
    const all = [
      errors(code({ code: '', percent: '', cap: 'x', minimumGoods: 'x', totalLimit: 'x', customerLimit: 'x', startDate: '2026-02-30', endDate: 'x' })),
      errors(offer({ quantity: '', price: '', goods: '', everyCategory: false, startTime: '10:00', endTime: '10:00' })),
      errors(code({ type: 'amount', amount: '', minimumGoods: '' })),
    ].flatMap((found) => Object.values(found))
    expect(all.length).toBeGreaterThan(12)
    for (const sentence of all) expect(voiceProblems(sentence), sentence).toEqual([])
  })

  it('keeps an amount to pay on every order', () => {
    // ₹200 off an order of ₹150 would leave nothing to pay, which no payment method accepts.
    expect(errors(code({ type: 'amount', amount: '200' })).minimumGoods).toMatch(/above the amount off/)
    expect(errors(code({ type: 'amount', amount: '200', minimumGoods: '200' })).minimumGoods).toBeDefined()
    expect(errors(code({ type: 'amount', amount: '200', minimumGoods: '201' }))).toEqual({})
  })

  it('names the items only where the wording does', () => {
    expect(namesItems({ type: 'percent', everyCategory: true })).toBe(false)
    expect(namesItems({ type: 'percent', everyCategory: false })).toBe(true)
    expect(namesItems({ type: 'bundle', everyCategory: true })).toBe(true)
    // Nothing is asked for what the items are called when the wording does not use it.
    expect(errors(code({ goods: '' }))).toEqual({})
    expect(discountLabel(terms(code({ firstOrderOnly: true, cap: '200' })))).toBe('10% off your first order, up to ₹200')
    expect(discountLabel(terms(offer()))).toBe('Any 2 shirts for ₹1,799')
  })
})

describe('its dates', () => {
  it('starts at midnight in India and ends with its last day', () => {
    const read = terms(offer({ startDate: '2026-12-24', endDate: '2026-12-31' }))
    expect(read.startsAt!.toISOString()).toBe('2026-12-23T18:30:00.000Z')
    expect(read.endsAt!.toISOString()).toBe('2026-12-31T18:30:00.000Z')
    const timed = terms(offer({ startDate: '2026-12-24', startTime: '18:00', endDate: '2026-12-25', endTime: '09:30' }))
    expect(timed.startsAt!.toISOString()).toBe('2026-12-24T12:30:00.000Z')
    expect(timed.endsAt!.toISOString()).toBe('2026-12-25T04:00:00.000Z')
    // One day only is a whole day.
    expect(errors(offer({ startDate: '2026-12-24', endDate: '2026-12-24' }))).toEqual({})
  })

  it('refuses days that do not exist, times without a day and an end before the start', () => {
    expect(istMoment('2026-02-30')).toBeNull()
    expect(istMoment('2028-02-29')).not.toBeNull()
    expect(istMoment('2026-12-24', '24:00')).toBeNull()
    expect(errors(offer({ startDate: '2026-02-30' })).startDate).toBe('Enter a valid date.')
    expect(errors(offer({ startTime: '10:00' })).startDate).toMatch(/clear the start time/)
    expect(errors(offer({ startDate: '2026-12-24', endDate: '2026-12-23' })).endDate).toBe('The end must be after the start.')
  })

  it('come back to the form as they were typed', () => {
    for (const value of [
      offer({ startDate: '2026-12-24', endDate: '2026-12-31' }),
      offer({ startDate: '2026-12-24', startTime: '18:05', endDate: '2026-12-25', endTime: '09:30', goods: 'linen shirts', everyCategory: false, categoryIds: [2, 4] }),
      code({ cap: '200', firstOrderOnly: true, customerLimit: '1', totalLimit: '500', includesSale: true }),
      code({ type: 'amount', amount: '1,200', minimumGoods: '1,99,999' }),
      offer({ type: 'multibuy', quantity: '3', percent: '15' }),
    ]) {
      const back = discountToForm(terms(value))
      expect(terms(back)).toEqual(terms(value))
      expect(back).toMatchObject({ startDate: value.startDate, startTime: value.startTime, endDate: value.endDate, endTime: value.endTime, minimumGoods: value.minimumGoods })
    }
  })

  it('read in words in the list', () => {
    const now = new Date('2026-12-22T10:00:00+05:30')
    const dates = (over: Partial<DiscountFormValue>) => discountDates(terms(offer(over)), now)
    expect(dates({})).toBe('No end date')
    expect(dates({ endDate: '2026-12-31' })).toBe('Until 31 December')
    expect(dates({ startDate: '2026-12-24', startTime: '18:00' })).toBe('From 24 December, 6 pm')
    expect(dates({ startDate: '2026-12-24', endDate: '2027-01-02' })).toBe('24 December to 2 January 2027')
  })

  it('and its limit decide what state it is in', () => {
    const now = new Date('2026-12-22T10:00:00+05:30')
    const state = (over: object) => discountState({ startsAt: null, endsAt: null, active: true, totalLimit: null, uses: 0, ...over }, now)
    expect(state({})).toBe('active')
    expect(state({ active: false })).toBe('paused')
    expect(state({ startsAt: istMoment('2026-12-24') })).toBe('scheduled')
    expect(state({ endsAt: istMoment('2026-12-22') })).toBe('ended')
    // Over is over, paused or not.
    expect(state({ endsAt: istMoment('2026-12-22'), active: false })).toBe('ended')
    expect(state({ totalLimit: 5, uses: 5 })).toBe('redeemed')
    expect(state({ totalLimit: 5, uses: 4 })).toBe('active')
  })
})

describe('what it does, beside the form', () => {
  const products: DiscountProduct[] = [
    { name: 'The Oxford Shirt', price: rupees(999), categoryId: 1, onSale: false },
    { name: 'The Linen Shirt', price: rupees(1_199), categoryId: 2, onSale: false },
    { name: 'The Chambray Shirt', price: rupees(799), categoryId: 1, onSale: true },
    { name: 'The Crew Neck T-Shirt', price: rupees(599), categoryId: 6, onSale: false },
  ]

  it('works out one order with the dearest item covered', () => {
    expect(discountEffect(terms(offer({ everyCategory: false, categoryIds: [1, 2] })), products)).toEqual({
      covered: 2,
      saleLeftOut: 1,
      example: { quantity: 2, product: 'The Linen Shirt', goods: rupees(2_398), pays: rupees(1_799), saves: rupees(599) },
    })
    // Enough of it to reach the minimum order value.
    expect(discountEffect(terms(code({ type: 'amount', amount: '200', minimumGoods: '1,999' })), products).example).toEqual({ quantity: 2, product: 'The Linen Shirt', goods: rupees(2_398), pays: rupees(2_198), saves: rupees(200) })
  })

  it('shows when nothing is covered or nothing is saved', () => {
    expect(discountEffect(terms(offer({ everyCategory: false, categoryIds: [9] })), products)).toEqual({ covered: 0, saleLeftOut: 0, example: null })
    // Two at the dearest price already cost less than the offer.
    expect(discountEffect(terms(offer({ price: '2,500' })), products)).toMatchObject({ covered: 3, example: null })
  })

  it('has an example of the wording for every kind of saving, in the shop’s voice', () => {
    expect(DISCOUNT_TYPES.map((t) => t.value)).toEqual(['percent', 'amount', 'bundle', 'multibuy'])
    for (const { label, example } of DISCOUNT_TYPES) for (const words of [label, example]) expect(voiceProblems(words), words).toEqual([])
  })
})
