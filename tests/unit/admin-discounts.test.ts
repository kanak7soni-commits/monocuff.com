/** Discounts as the office types them (src/lib/admin-discounts.ts): what is accepted, what is refused and why, dates in India, states, and the worked example. */

import { describe, expect, it } from 'vitest'
import {
  coveredBy,
  COVERS,
  DISCOUNT_TYPES,
  discountDates,
  discountEffect,
  fewestItems,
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
import { discountLabel, withCoverage, type GoodsWords } from '@/lib/discounts'
import { rupees, type Paise } from '@/lib/money'
import { voiceProblems } from '../voice'

const form = (over: Partial<DiscountFormValue>): DiscountFormValue => ({ ...NEW_DISCOUNT, ...over })
const code = (over: Partial<DiscountFormValue> = {}) => form({ kind: 'code', code: 'WELCOME10', percent: '10', ...over })
const offer = (over: Partial<DiscountFormValue> = {}) => form({ kind: 'offer', type: 'bundle', quantity: '2', price: '1,799', ...over })

/** Oxford (1) and linen shirts (2), T-shirts (6) hidden from the shop; and a hand-picked collection (4) of products 11 and 12. */
const WORDS: GoodsWords = {
  categories: [
    { id: 1, word: 'Oxford shirts', shirts: true, others: false },
    { id: 2, word: 'linen shirts', shirts: true, others: false },
    { id: 6, word: null, shirts: false, others: false },
  ],
  collections: [{ id: 4, word: 'festive shirts' }],
}
/** What customers read of a discount as typed. */
const label = (value: DiscountFormValue) => discountLabel(withCoverage(terms(value), WORDS, (id) => (id === 4 ? [11, 12] : [])))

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
    expect(terms(offer({ type: 'getfree', buy: '2', free: '1' })).rule).toEqual({ type: 'getfree', buy: 2, free: 1 })
    expect(terms(offer({ type: 'delivery', minimumGoods: '799' }))).toMatchObject({ rule: { type: 'delivery' }, minimumGoods: rupees(799) })
  })

  it('covers one way at a time: all items, categories, a collection or products', () => {
    const left = { categoryIds: [3, 1, 3], collectionId: 4, productIds: [12, 11, 12] }
    const covered = (over: Partial<DiscountFormValue>) => {
      const { categoryIds, collectionId, productIds } = terms(offer({ ...left, ...over }))
      return { categoryIds, collectionId, productIds }
    }
    const none = { categoryIds: [], collectionId: null, productIds: null }
    // Chosen before and then left for "All items": every item, now and later.
    expect(covered({ covers: 'all' })).toEqual(none)
    expect(covered({ covers: 'categories' })).toEqual({ ...none, categoryIds: [1, 3] })
    expect(covered({ covers: 'collection' })).toEqual({ ...none, collectionId: 4 })
    // Products stay in the order they were chosen in.
    expect(covered({ covers: 'products' })).toEqual({ ...none, productIds: [12, 11] })
    // Free delivery is for the whole order, whatever was chosen for another saving.
    expect(covered({ covers: 'products', type: 'delivery' })).toEqual(none)
    expect(coveredBy(form({ ...left, covers: 'collection' }))).toEqual({ ...none, collectionId: 4 })
    expect(COVERS.map((option) => option.value)).toEqual(['all', 'categories', 'collection', 'products'])
  })

  it('shows a code in the shop only when it is asked to, and never an offer', () => {
    expect(NEW_DISCOUNT.shown).toBe(false)
    expect(terms(code()).shown).toBe(false)
    expect(terms(code({ shown: true })).shown).toBe(true)
    expect(terms(offer({ shown: true })).shown).toBe(false)
  })

  it('is for online payment only when it is asked to be, code or offer', () => {
    expect(NEW_DISCOUNT.onlineOnly).toBe(false)
    expect(label(code({ percent: '5', onlineOnly: true }))).toBe('5% off your order when you pay online')
    expect(terms(offer({ onlineOnly: true })).onlineOnly).toBe(true)
  })

  it('ignores what another choice left in the form', () => {
    // An offer applies to every bag: who and how often are asked of a code only.
    const read = terms(offer({ code: 'LEFTOVER', firstOrderOnly: true, totalLimit: '5', customerLimit: 'abc', percent: 'abc', cap: 'abc' }))
    expect(read).toMatchObject({ kind: 'offer', code: null, firstOrderOnly: false, totalLimit: null, customerLimit: null })
    // Free delivery is taken off no item: Sale items and what the items are called are not asked.
    expect(terms(offer({ type: 'delivery', includesSale: true, goods: 'linen shirts', price: 'abc', quantity: 'abc' }))).toMatchObject({ includesSale: false, goods: '' })
  })

  it('says what is wrong with each field, in plain words', () => {
    expect(errors(code({ code: 'AB' })).code).toBe('Enter a code of 3 to 20 letters and numbers, for example WELCOME10.')
    expect(errors(code({ code: 'SAVE-10' })).code).toMatch(/letters and numbers/)
    for (const percent of ['', '0', '91', '10.5', '7,5', 'ten']) expect(errors(code({ percent })).percent).toBe('Enter a whole percentage from 1 to 90.')
    expect(errors(code({ cap: 'lots' })).cap).toMatch(/or leave this field blank/)
    expect(errors(offer({ quantity: '1' })).quantity).toBe('Enter a number of items from 2 to 10.')
    expect(errors(offer({ price: '' })).price).toMatch(/for example 1,799/)
    expect(errors(offer({ goods: 'Shirts' })).goods).toBe('Use lower case, as in a sentence: shirts.')
    expect(errors(offer({ goods: 'T-shirts' })).goods).toBeUndefined()
    expect(errors(offer({ goods: 'shirts!' })).goods).toBe('Enter up to 30 letters, for example “linen shirts”, or leave this field blank.')
    // Text far too long is refused like any other, never read as a blank field, which would call the items something else.
    for (const length of [31, 201, 5_000]) expect(errors(offer({ goods: 'linen '.repeat(1_000).slice(0, length - 1) + 's' })).goods, String(length)).toMatch(/^Enter up to 30 letters/)
    expect(errors(offer({ covers: 'categories' })).categoryIds).toBe('Choose at least one category.')
    expect(errors(offer({ covers: 'collection' })).collectionId).toBe('Choose a collection.')
    expect(errors(offer({ covers: 'products' })).productIds).toBe('Choose at least one product.')
    expect(errors(offer({ type: 'getfree', buy: '0', free: '11' }))).toEqual({ buy: 'Enter a number of items from 1 to 10.', free: 'Enter a number of items from 1 to 10.' })
    // A page left open while the shop was updated sends no choice of items: nothing is guessed.
    expect(errors({ ...offer(), covers: undefined }).kind).toBe('Please reload the page and try again.')
    expect(errors(code({ totalLimit: '0' })).totalLimit).toMatch(/whole number/)
    expect(errors(null).kind).toBeDefined()
    const all = [
      errors(code({ code: '', percent: '', cap: 'x', minimumGoods: 'x', totalLimit: 'x', customerLimit: 'x', startDate: '2026-02-30', endDate: 'x' })),
      errors(offer({ quantity: '', price: '', goods: '1', covers: 'categories', startTime: '10:00', endTime: '10:00' })),
      errors(offer({ type: 'getfree', buy: '', free: '', covers: 'products' })),
      errors(offer({ covers: 'collection' })),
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
    expect(namesItems({ type: 'percent', covers: 'all' })).toBe(false)
    expect(namesItems({ type: 'percent', covers: 'categories' })).toBe(true)
    expect(namesItems({ type: 'bundle', covers: 'all' })).toBe(true)
    expect(namesItems({ type: 'getfree', covers: 'all' })).toBe(true)
    expect(namesItems({ type: 'delivery', covers: 'products' })).toBe(false)
    // Words typed for a wording that names no items are not kept.
    expect(terms(code({ goods: 'linen shirts' })).goods).toBe('')
    expect(label(code({ firstOrderOnly: true, cap: '200' }))).toBe('10% off your first order, up to ₹200')
    expect(label(offer())).toBe('Any 2 shirts for ₹1,799')
  })

  it('calls them what is covered until something else is typed', () => {
    const three = (over: Partial<DiscountFormValue>) => label(offer({ type: 'multibuy', quantity: '3', percent: '15', ...over }))
    expect(three({})).toBe('15% off 3 or more shirts')
    expect(three({ covers: 'categories', categoryIds: [2] })).toBe('15% off 3 or more linen shirts')
    expect(three({ covers: 'collection', collectionId: 4 })).toBe('15% off 3 or more festive shirts')
    expect(three({ covers: 'products', productIds: [11] })).toBe('15% off 3 or more eligible items')
    // Both categories of shirts are all the shirts there are.
    expect(three({ covers: 'categories', categoryIds: [1, 2] })).toBe('15% off 3 or more shirts')
    expect(three({ covers: 'categories', categoryIds: [2], goods: 'summer shirts' })).toBe('15% off 3 or more summer shirts')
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
      offer({ startDate: '2026-12-24', startTime: '18:05', endDate: '2026-12-25', endTime: '09:30', goods: 'summer shirts', covers: 'categories', categoryIds: [2, 4] }),
      code({ cap: '200', firstOrderOnly: true, customerLimit: '1', totalLimit: '500', includesSale: true, shown: true, onlineOnly: true }),
      offer({ type: 'getfree', buy: '3', free: '2', covers: 'collection', collectionId: 4 }),
      offer({ covers: 'products', productIds: [12, 11] }),
      code({ type: 'delivery', minimumGoods: '799' }),
      code({ type: 'amount', amount: '1,200', minimumGoods: '1,99,999' }),
      offer({ type: 'multibuy', quantity: '3', percent: '15' }),
    ]) {
      const back = discountToForm(terms(value), WORDS)
      expect(terms(back)).toEqual(terms(value))
      expect(back).toMatchObject({ type: value.type, covers: value.covers, goods: value.goods, buy: value.buy, free: value.free, shown: value.shown, onlineOnly: value.onlineOnly, startDate: value.startDate, startTime: value.startTime, endDate: value.endDate, endTime: value.endTime, minimumGoods: value.minimumGoods })
    }
  })

  it('leave a word blank that is what the items are called anyway, so that it follows them', () => {
    const typed = (goods: string) => discountToForm(terms(offer({ covers: 'categories', categoryIds: [2], goods })), WORDS).goods
    expect(typed('linen shirts')).toBe('')
    expect(typed('shirts')).toBe('shirts')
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
    { productId: 10, name: 'The Oxford Shirt', price: rupees(999), categoryId: 1, onSale: false },
    { productId: 11, name: 'The Linen Shirt', price: rupees(1_199), categoryId: 2, onSale: false },
    { productId: 12, name: 'The Chambray Shirt', price: rupees(799), categoryId: 1, onSale: true },
    { productId: 13, name: 'The Crew Neck T-Shirt', price: rupees(599), categoryId: 6, onSale: false },
  ]
  /** Standard delivery at ₹79, free from ₹999. */
  const fee = (goods: Paise) => (goods >= rupees(999) ? 0 : rupees(79))
  const effect = (value: DiscountFormValue) => discountEffect(withCoverage(terms(value), WORDS, (id) => (id === 4 ? [11, 12] : [])), products, fee)

  it('works out one order with the dearest item covered', () => {
    expect(effect(offer({ covers: 'categories', categoryIds: [1, 2] }))).toEqual({
      covered: 2,
      saleLeftOut: 1,
      example: { quantity: 2, product: 'The Linen Shirt', full: rupees(2_398), pays: rupees(1_799), saves: rupees(599) },
    })
    // Enough of it to reach the minimum order value.
    expect(effect(code({ type: 'amount', amount: '200', minimumGoods: '1,999' })).example).toEqual({ quantity: 2, product: 'The Linen Shirt', full: rupees(2_398), pays: rupees(2_198), saves: rupees(200) })
    // One of three free, and one paid for online as any other.
    expect(effect(offer({ type: 'getfree' })).example).toEqual({ quantity: 3, product: 'The Linen Shirt', full: rupees(3_597), pays: rupees(2_398), saves: rupees(1_199) })
    expect(effect(code({ percent: '5', onlineOnly: true })).example?.saves).toBe(rupees(60))
  })

  it('counts the fewest items an order needs, to compare with the most it may hold', () => {
    const fewest = (value: DiscountFormValue) => fewestItems(terms(value), products)
    expect(fewest(code({ percent: '5' }))).toBe(1)
    expect(fewest(offer({ type: 'getfree', buy: '4', free: '1' }))).toBe(5)
    expect(fewest(offer({ type: 'multibuy', quantity: '3', percent: '10' }))).toBe(3)
    // Two of the dearest item reach ₹1,999, and nine of it ₹10,000.
    expect(fewest(code({ type: 'amount', amount: '200', minimumGoods: '1,999' }))).toBe(2)
    expect(fewest(code({ type: 'amount', amount: '200', minimumGoods: '10,000' }))).toBe(9)
    expect(fewestItems(terms(code({ percent: '5' })), [])).toBe(1)
  })

  it('counts the products of a collection, and those chosen one by one', () => {
    expect(effect(offer({ covers: 'collection', collectionId: 4 }))).toMatchObject({ covered: 1, saleLeftOut: 1, example: { product: 'The Linen Shirt' } })
    expect(effect(offer({ covers: 'collection', collectionId: 4, includesSale: true }))).toMatchObject({ covered: 2, saleLeftOut: 0 })
    expect(effect(offer({ covers: 'products', productIds: [10] }))).toMatchObject({ covered: 1, saleLeftOut: 0, example: { product: 'The Oxford Shirt' } })
  })

  it('works out free delivery on an order that pays for it', () => {
    // The dearest item is delivered free already: the example is one that is not.
    expect(effect(offer({ type: 'delivery' })).example).toEqual({ quantity: 1, product: 'The Chambray Shirt', full: rupees(878), pays: rupees(799), saves: rupees(79) })
    // Asking for as much as makes delivery free anyway saves nobody anything.
    expect(effect(offer({ type: 'delivery', minimumGoods: '999' })).example).toBeNull()
  })

  it('shows when nothing is covered or nothing is saved', () => {
    expect(effect(offer({ covers: 'categories', categoryIds: [9] }))).toEqual({ covered: 0, saleLeftOut: 0, example: null })
    // Two at the dearest price already cost less than the offer.
    expect(effect(offer({ price: '2,500' }))).toMatchObject({ covered: 3, example: null })
  })

  it('has an example of the wording for every kind of saving, in the shop’s voice', () => {
    expect(DISCOUNT_TYPES.map((t) => t.value)).toEqual(['percent', 'amount', 'bundle', 'getfree', 'multibuy', 'delivery'])
    for (const { label: name, example } of DISCOUNT_TYPES) for (const words of [name, example]) expect(voiceProblems(words), words).toEqual([])
  })
})
