/** Discount codes and offers (src/lib/discounts.ts): coverage, savings to the paisa, which one applies, and what the customer reads. */

import { describe, expect, it } from 'vitest'
import {
  bestOffer,
  CODE_PATTERN,
  codesInBag,
  codesOnProduct,
  coversItem,
  decide,
  discountConditions,
  discountLabel,
  discountRowLabel,
  freeDeliveryShort,
  goodsWord,
  hasEnded,
  isRunning,
  leftOutInCash,
  nextOffer,
  normaliseCode,
  offerEnds,
  offersFor,
  onOrder,
  paidForUnits,
  refusal,
  savingOf,
  share,
  shownCodeLine,
  unitPrices,
  UNKNOWN_CODE,
  withCoverage,
  wordFits,
  type CodeStanding,
  type Discount,
  type DiscountLine,
  type GoodsWords,
  type OrderTerms,
} from '@/lib/discounts'
import { rupees } from '@/lib/money'
import { voiceProblems } from '../voice'

const NOW = new Date('2026-12-21T12:00:00+05:30')
/** The end of a discount whose last day is Saturday 26 December: the midnight after it. */
const AFTER_THE_26TH = new Date('2026-12-27T00:00:00+05:30')
const OXFORD = 1
const LINEN = 2
const CUBAN = 3
const TSHIRTS = 6
const SHIRTS = [OXFORD, LINEN, CUBAN, 4, 5]

/** A line of one product: the product's number is its line's. */
const line = (key: number, price: number, quantity = 1, categoryId = OXFORD, onSale = false): DiscountLine => ({ key, unitPrice: rupees(price), quantity, productId: key, categoryId, onSale })

const terms = (over: Partial<Discount> & Pick<Discount, 'rule'>): Discount => ({
  id: 1,
  kind: 'offer',
  code: null,
  goods: 'shirts',
  minimumGoods: 0,
  firstOrderOnly: false,
  onlineOnly: false,
  categoryIds: SHIRTS,
  productIds: null,
  includesSale: false,
  startsAt: null,
  endsAt: null,
  ...over,
})
const ANY_TWO = terms({ rule: { type: 'bundle', quantity: 2, price: rupees(1_799) } })
const WELCOME = terms({ id: 2, kind: 'code', code: 'WELCOME10', goods: 'items', categoryIds: [], firstOrderOnly: true, rule: { type: 'percent', percent: 10, cap: rupees(200) } })
const standing = (discount: Discount, over: Partial<CodeStanding> = {}): CodeStanding => ({ discount, active: true, uses: 0, totalLimit: null, customerUses: 0, customerLimit: null, hasOrdered: false, ...over })

const total = (map: ReadonlyMap<number, number>) => [...map.values()].reduce((a, b) => a + b, 0)

describe('what a discount covers', () => {
  it('leaves out items on Sale unless it includes them, and other categories', () => {
    expect(coversItem(ANY_TWO, { productId: 1, categoryId: OXFORD, onSale: false })).toBe(true)
    expect(coversItem(ANY_TWO, { productId: 1, categoryId: OXFORD, onSale: true })).toBe(false)
    expect(coversItem({ ...ANY_TWO, includesSale: true }, { productId: 1, categoryId: OXFORD, onSale: true })).toBe(true)
    expect(coversItem(ANY_TWO, { productId: 1, categoryId: TSHIRTS, onSale: false })).toBe(false)
    expect(coversItem(WELCOME, { productId: 1, categoryId: TSHIRTS, onSale: false })).toBe(true)
  })
  it('covers the products of its list alone, whatever their categories, and still leaves out those on Sale', () => {
    const chosen = { ...ANY_TWO, categoryIds: [], productIds: [3, 8] }
    expect(coversItem(chosen, { productId: 8, categoryId: TSHIRTS, onSale: false })).toBe(true)
    expect(coversItem(chosen, { productId: 8, categoryId: TSHIRTS, onSale: true })).toBe(false)
    expect(coversItem({ ...chosen, includesSale: true }, { productId: 8, categoryId: TSHIRTS, onSale: true })).toBe(true)
    expect(coversItem(chosen, { productId: 1, categoryId: OXFORD, onSale: false })).toBe(false)
    // A collection with nothing in it covers nothing, never everything.
    expect(coversItem({ ...chosen, productIds: [] }, { productId: 1, categoryId: OXFORD, onSale: false })).toBe(false)
  })
  it('reads the products of a collection when the discount is read, and a list of products as it is', () => {
    const stored = { categoryIds: [], collectionId: 4, productIds: null, goods: '' }
    const words: GoodsWords = { categories: [], collections: [{ id: 4, word: 'festive shirts' }] }
    expect(withCoverage(stored, words, (id) => (id === 4 ? [3, 8] : []))).toMatchObject({ productIds: [3, 8], goods: 'festive shirts' })
    expect(withCoverage({ ...stored, collectionId: null, productIds: [5] }, words, () => [3])).toMatchObject({ productIds: [5], goods: 'eligible items' })
  })
})

describe('what the items covered are called', () => {
  const shirts = (id: number, word: string | null) => ({ id, word, shirts: true, others: false })
  const none = { categoryIds: [], collectionId: null, productIds: null }
  /** The shop with only shirts: T-shirts are hidden, so nothing of theirs is sold. */
  const onlyShirts: GoodsWords = {
    categories: [shirts(OXFORD, 'Oxford shirts'), shirts(LINEN, 'linen shirts'), shirts(CUBAN, 'Cuban collar shirts'), { id: TSHIRTS, word: null, shirts: false, others: false }],
    collections: [{ id: 4, word: 'festive shirts' }, { id: 5, word: null }, { id: 6, word: 'the Office Edit' }],
  }
  const withTshirts: GoodsWords = { ...onlyShirts, categories: [...onlyShirts.categories.slice(0, 3), { id: TSHIRTS, word: 'T-shirts', shirts: false, others: true }] }

  it('is the word for everything: shirts while the shop shows only shirts, items otherwise', () => {
    expect(goodsWord(none, onlyShirts)).toBe('shirts')
    expect(goodsWord(none, withTshirts)).toBe('items')
    expect(goodsWord(none, { categories: [], collections: [] })).toBe('items')
  })
  it('is the name of the one category or collection, as written in a sentence', () => {
    expect(goodsWord({ ...none, categoryIds: [LINEN] }, onlyShirts)).toBe('linen shirts')
    expect(goodsWord({ ...none, collectionId: 4 }, onlyShirts)).toBe('festive shirts')
    // A name that is not a word for items, so that they can be counted: "Any 2 items from the Office Edit for ₹1,799".
    expect(goodsWord({ ...none, collectionId: 6 }, onlyShirts)).toBe('items from the Office Edit')
  })
  it('names nothing that is hidden from the shop, or gone', () => {
    expect(goodsWord({ ...none, categoryIds: [TSHIRTS] }, onlyShirts)).toBe('eligible items')
    expect(goodsWord({ ...none, collectionId: 5 }, onlyShirts)).toBe('eligible items')
    expect(goodsWord({ ...none, collectionId: 99 }, onlyShirts)).toBe('eligible items')
  })
  it('promises no more than is covered for several categories and chosen products', () => {
    expect(goodsWord({ ...none, categoryIds: [OXFORD, LINEN] }, onlyShirts)).toBe('eligible items')
    expect(goodsWord({ ...none, productIds: [1, 2] }, onlyShirts)).toBe('eligible items')
    // All the shirts there are, and only shirts: "shirts" is what they are, T-shirts or not.
    expect(goodsWord({ ...none, categoryIds: [OXFORD, LINEN, CUBAN] }, onlyShirts)).toBe('shirts')
    expect(goodsWord({ ...none, categoryIds: [OXFORD, LINEN, CUBAN] }, withTshirts)).toBe('shirts')
    // Everything the shop sells, category by category.
    expect(goodsWord({ ...none, categoryIds: [OXFORD, LINEN, CUBAN, TSHIRTS] }, withTshirts)).toBe('items')
  })
  it('says when a word typed no longer names what is covered', () => {
    expect(wordFits('shirts', { ...none, categoryIds: [LINEN] }, onlyShirts)).toBe(false)
    expect(wordFits('Linen shirts', { ...none, categoryIds: [LINEN] }, onlyShirts)).toBe(true)
    expect(wordFits('linen shirts', { ...none, categoryIds: [LINEN, OXFORD] }, onlyShirts)).toBe(false)
    expect(wordFits('shirts', none, onlyShirts)).toBe(true)
    expect(wordFits('shirts', none, withTshirts)).toBe(false)
    // A category of shirts added since, which the offer does not cover.
    const added: GoodsWords = { ...onlyShirts, categories: [...onlyShirts.categories, shirts(9, 'corduroy shirts')] }
    expect(wordFits('shirts', { ...none, categoryIds: [OXFORD, LINEN, CUBAN] }, onlyShirts)).toBe(true)
    expect(wordFits('shirts', { ...none, categoryIds: [OXFORD, LINEN, CUBAN] }, added)).toBe(false)
    // A collection by its name, with or without its items; not by another's.
    expect(wordFits('the Office Edit', { ...none, collectionId: 6 }, onlyShirts)).toBe(true)
    expect(wordFits('items from the Office Edit', { ...none, collectionId: 6 }, onlyShirts)).toBe(true)
    expect(wordFits('items from the Office Edit', { ...none, collectionId: 4 }, onlyShirts)).toBe(false)
    // The owner's own words, and none.
    expect(wordFits('office shirts', { ...none, categoryIds: [LINEN] }, onlyShirts)).toBe(true)
    expect(wordFits('', { ...none, categoryIds: [LINEN] }, onlyShirts)).toBe(true)
  })
  it('takes "items" where everything in the shop is covered, and "eligible items" anywhere', () => {
    expect(wordFits('items', none, onlyShirts)).toBe(true)
    expect(wordFits('items', { ...none, categoryIds: [OXFORD, LINEN, CUBAN] }, onlyShirts)).toBe(true)
    // Every shirt there is, but not the T-shirts.
    expect(wordFits('items', { ...none, categoryIds: [OXFORD, LINEN, CUBAN] }, withTshirts)).toBe(false)
    expect(wordFits('items', { ...none, categoryIds: [LINEN] }, onlyShirts)).toBe(false)
    expect(wordFits('items', { ...none, productIds: [3] }, onlyShirts)).toBe(false)
    expect(wordFits('items', { ...none, collectionId: 6 }, onlyShirts)).toBe(false)
    for (const covered of [none, { ...none, categoryIds: [LINEN] }, { ...none, collectionId: 6 }]) expect(wordFits('eligible items', covered, withTshirts)).toBe(true)
  })
})

describe('sharing an amount', () => {
  it('gives whole paise in proportion, the paise left over to the largest values', () => {
    expect(share(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(share(1, [500, 900])).toEqual([0, 1])
    expect(share(0, [500])).toEqual([0])
    expect(share(10, [])).toEqual([])
  })
  it('always adds up, never gives a value more than itself, and is exact with large amounts', () => {
    for (let seed = 1; seed < 400; seed++) {
      const values = Array.from({ length: 1 + (seed % 7) }, (_, i) => ((seed * 7919 + i * 104_729) % 250_000) + 1)
      const all = values.reduce((a, b) => a + b, 0)
      const amount = (seed * 15_485_863) % (all + 1)
      const shares = share(amount, values)
      expect(shares.reduce((a, b) => a + b, 0)).toBe(amount)
      shares.forEach((paise, i) => expect(paise).toBeLessThanOrEqual(values[i]!))
    }
    expect(share(99_999_999_99, [99_999_999_99, 99_999_999_99]).reduce((a, b) => a + b, 0)).toBe(99_999_999_99)
  })
})

describe('what a discount saves', () => {
  it('takes a percentage up to the next whole rupee, never past its cap', () => {
    const tenPercent = terms({ rule: { type: 'percent', percent: 10, cap: null } })
    expect(savingOf(tenPercent, [line(1, 1_049)]).amount).toBe(rupees(105))
    expect(savingOf(tenPercent, [line(1, 1_000)]).amount).toBe(rupees(100))
    expect(savingOf(WELCOME, [line(1, 1_199, 2)]).amount).toBe(rupees(200))
    expect(savingOf(WELCOME, [line(1, 999)]).amount).toBe(rupees(100))
  })
  it('takes a fixed amount off the items it covers, never more than they cost', () => {
    const flat = terms({ rule: { type: 'amount', amount: rupees(200) }, categoryIds: [LINEN], minimumGoods: rupees(999) })
    const saving = savingOf(flat, [line(1, 999), line(2, 150, 1, LINEN)])
    expect(saving.amount).toBe(rupees(150))
    expect([...saving.byLine.keys()]).toEqual([2])
    expect(savingOf(flat, [line(2, 500, 1, LINEN)]).amount).toBe(0)
  })
  it('groups the dearest items first and leaves a group that costs less as it is', () => {
    // 1,199 + 1,199 and 999 + 699: only the first pair costs more than ₹1,799.
    const lines = [line(1, 999), line(2, 1_199, 2, LINEN), line(3, 699, 1, CUBAN)]
    const saving = savingOf(ANY_TWO, lines)
    expect(saving.amount).toBe(rupees(1_199 * 2 - 1_799))
    expect([...saving.byLine.entries()]).toEqual([[2, rupees(599)]])
    // An odd one out is paid for in full.
    expect(savingOf(ANY_TWO, [line(1, 999, 3)]).amount).toBe(rupees(199))
    expect(savingOf(ANY_TWO, [line(1, 999)]).amount).toBe(0)
    expect(savingOf(ANY_TWO, [line(1, 699, 2, CUBAN)]).amount).toBe(0)
  })
  it('counts neither Sale items nor T-shirts towards any 2 shirts', () => {
    expect(savingOf(ANY_TWO, [line(1, 1_199), line(2, 1_199, 1, LINEN, true)]).amount).toBe(0)
    expect(savingOf(ANY_TWO, [line(1, 1_199), line(2, 1_199, 1, TSHIRTS)]).amount).toBe(0)
  })
  it('needs enough items for a percentage off several', () => {
    const three = terms({ rule: { type: 'multibuy', quantity: 3, percent: 10 } })
    expect(savingOf(three, [line(1, 1_000, 2)]).amount).toBe(0)
    expect(savingOf(three, [line(1, 1_000, 2), line(2, 1_000, 1, LINEN)]).amount).toBe(rupees(300))
  })
  it('gives the lowest priced of every full group free, the dearest grouped first, and shares it inside the group', () => {
    const twoGetOne = terms({ rule: { type: 'getfree', buy: 2, free: 1 } })
    // 1,199 + 1,049 + 999, then 899 + 849: one full group, whose lowest is ₹999.
    const saving = savingOf(twoGetOne, [line(1, 899), line(2, 1_199), line(3, 849), line(4, 1_049), line(5, 999)])
    expect(saving.amount).toBe(rupees(999))
    expect([...saving.byLine.keys()].sort()).toEqual([2, 4, 5])
    expect(total(saving.byLine)).toBe(rupees(999))
    // Each pays the same part of its price, 2,248 of 3,247, with the paise left over off the dearest.
    expect([saving.byLine.get(2), saving.byLine.get(4), saving.byLine.get(5)]).toEqual([36_890, 32_274, 30_736])
    // Two groups: the lowest of each.
    expect(savingOf(twoGetOne, [line(1, 999, 6)]).amount).toBe(rupees(999) * 2)
    expect(savingOf(twoGetOne, [line(1, 1_199, 3), line(2, 899, 3, LINEN)]).amount).toBe(rupees(1_199 + 899))
    expect(savingOf(twoGetOne, [line(1, 999, 2)]).amount).toBe(0)
    // Sale items and T-shirts fill no group.
    expect(savingOf(twoGetOne, [line(1, 999, 2), line(2, 899, 1, OXFORD, true), line(3, 699, 1, TSHIRTS)]).amount).toBe(0)
  })
  it('gives several free: buy 3, get 2', () => {
    const threeGetTwo = terms({ rule: { type: 'getfree', buy: 3, free: 2 } })
    expect(savingOf(threeGetTwo, [line(1, 1_199, 3), line(2, 999), line(3, 849)]).amount).toBe(rupees(999 + 849))
    expect(savingOf(threeGetTwo, [line(1, 1_199, 4)]).amount).toBe(0)
  })
  it('adds up across lines whatever the bag', () => {
    const rules: Discount['rule'][] = [
      { type: 'getfree', buy: 2, free: 1 },
      { type: 'getfree', buy: 1, free: 3 },
      { type: 'percent', percent: 15, cap: null },
      { type: 'amount', amount: rupees(333) },
      { type: 'bundle', quantity: 3, price: rupees(1_999) },
      { type: 'multibuy', quantity: 2, percent: 12 },
    ]
    for (let seed = 1; seed < 200; seed++) {
      const lines = Array.from({ length: 1 + (seed % 5) }, (_, i) => line(i + 1, 599 + ((seed * 37 + i * 211) % 700), 1 + ((seed + i) % 5), 1 + ((seed + i) % 5)))
      for (const rule of rules) {
        const saving = savingOf(terms({ rule }), lines)
        expect(total(saving.byLine)).toBe(saving.amount)
        for (const [key, paise] of saving.byLine) {
          const own = lines.find((l) => l.key === key)!
          expect(paise).toBeGreaterThanOrEqual(0)
          expect(paise).toBeLessThanOrEqual(own.unitPrice * own.quantity)
        }
      }
    }
  })
})

describe('an order line after its discount', () => {
  it('shares the line’s discount between its units, to the paisa', () => {
    const ordered = { unitPrice: rupees(999), quantity: 3, discount: rupees(200) }
    const units = unitPrices(ordered)
    expect(units).toHaveLength(3)
    expect(units.reduce((a, b) => a + b, 0)).toBe(rupees(999) * 3 - rupees(200))
    expect(Math.max(...units) - Math.min(...units)).toBeLessThanOrEqual(1)
  })
  it('refunds exactly what was paid, however the returns are split', () => {
    const ordered = { unitPrice: rupees(1_049), quantity: 5, discount: 33_333 }
    const paid = rupees(1_049) * 5 - 33_333
    expect(paidForUnits(ordered, 5)).toBe(paid)
    expect(paidForUnits(ordered, 2) + paidForUnits(ordered, 1, 2) + paidForUnits(ordered, 2, 3)).toBe(paid)
    expect(paidForUnits({ ...ordered, discount: 0 }, 2)).toBe(rupees(1_049) * 2)
  })
})

describe('the one discount an order gets', () => {
  const PAIR = [line(1, 999), line(2, 1_199, 1, LINEN)]
  it('is the larger saving, and says why the code was not used', () => {
    // Any 2 saves ₹399; 10% saves ₹220, capped at ₹200.
    const decision = decide(PAIR, [ANY_TWO], { code: 'WELCOME10', standing: standing(WELCOME) }, NOW)
    expect(decision.applied).toMatchObject({ kind: 'offer', amount: rupees(399), label: 'Any 2 shirts for ₹1,799' })
    expect(decision.code).toEqual({ code: 'WELCOME10', applied: false, refused: false, message: 'Any 2 shirts for ₹1,799 saves you more, so WELCOME10 was not used.' })
  })
  it('is the code when it saves more', () => {
    const decision = decide([line(1, 999)], [ANY_TWO], { code: 'WELCOME10', standing: standing(WELCOME) }, NOW)
    expect(decision.applied).toMatchObject({ kind: 'code', code: 'WELCOME10', amount: rupees(100) })
    expect(decision.code).toEqual({ code: 'WELCOME10', applied: true, refused: false, message: '10% off your first order, up to ₹200.' })
  })
  it('keeps the code for another order when both save the same', () => {
    const flat = terms({ id: 9, kind: 'code', code: 'FLAT399', goods: 'items', categoryIds: [], rule: { type: 'amount', amount: rupees(399) }, minimumGoods: rupees(999) })
    const decision = decide(PAIR, [ANY_TWO], { code: 'FLAT399', standing: standing(flat) }, NOW)
    expect(decision.applied?.kind).toBe('offer')
    expect(decision.code?.message).toBe('Any 2 shirts for ₹1,799 saves you the same amount, so FLAT399 was not used.')
  })
  it('applies the best running offer without a code, the older one when two save the same', () => {
    expect(decide(PAIR, [ANY_TWO], null, NOW).applied?.amount).toBe(rupees(399))
    const same = { ...ANY_TWO, id: 7 }
    expect(bestOffer([same, ANY_TWO], PAIR, NOW)?.id).toBe(1)
    const better = terms({ id: 8, rule: { type: 'percent', percent: 50, cap: null } })
    expect(bestOffer([ANY_TWO, better], PAIR, NOW)?.id).toBe(8)
    expect(bestOffer([{ ...ANY_TWO, endsAt: NOW }], PAIR, NOW)).toBeNull()
  })
  it('keeps the offer when the code is refused, and says why', () => {
    const decision = decide(PAIR, [ANY_TWO], { code: 'NOSUCH', standing: null }, NOW)
    expect(decision.applied?.kind).toBe('offer')
    expect(decision.code).toEqual({ code: 'NOSUCH', applied: false, refused: true, message: UNKNOWN_CODE })
  })
  it('says nothing of a code while the bag is empty', () => {
    expect(decide([], [ANY_TWO], { code: 'WELCOME10', standing: standing(WELCOME) }, NOW)).toEqual({ applied: null, code: { code: 'WELCOME10', applied: false, refused: false, message: null } })
  })
})

describe('what an order saves, with its delivery', () => {
  /** Standard delivery at ₹79, free from ₹999. */
  const delivered: OrderTerms = { deliveryFee: (goods) => (goods >= rupees(999) ? 0 : rupees(79)) }
  const FREE = terms({ id: 5, goods: 'items', categoryIds: [], minimumGoods: rupees(799), rule: { type: 'delivery' } })
  const code = (over: Partial<Discount> & Pick<Discount, 'rule'>): Discount => terms({ id: 6, kind: 'code', code: 'FREEDEL', goods: 'items', categoryIds: [], ...over })

  it('is the standard fee for free delivery, on orders that meet its minimum', () => {
    expect(onOrder(FREE, [line(1, 849)], delivered)).toMatchObject({ amount: 0, delivery: rupees(79), total: rupees(79) })
    expect(onOrder(FREE, [line(1, 699)], delivered).total).toBe(0)
    // Free already, delivered express, or not delivered at all.
    expect(onOrder(FREE, [line(1, 999)], delivered).total).toBe(0)
    expect(onOrder(FREE, [line(1, 849)], { ...delivered, express: true }).total).toBe(0)
    expect(onOrder(FREE, [line(1, 849)]).total).toBe(0)
    expect(onOrder(FREE, [], delivered).total).toBe(0)
  })
  it('counts the fee a saving on the goods brings back', () => {
    // ₹1,049 less ₹105 is ₹944: under the threshold, so ₹79 is charged that was not.
    const tenPercent = code({ rule: { type: 'percent', percent: 10, cap: null } })
    expect(onOrder(tenPercent, [line(1, 1_049)], delivered)).toMatchObject({ amount: rupees(105), delivery: 0, total: rupees(26) })
    // ₹20 off ₹999 would cost the customer ₹59 more: it does not apply, and says so.
    const small = code({ rule: { type: 'amount', amount: rupees(20) }, minimumGoods: rupees(500) })
    const decision = decide([line(1, 999)], [], { code: 'FREEDEL', standing: standing(small) }, NOW, delivered)
    expect(decision.applied).toBeNull()
    expect(decision.code).toEqual({ code: 'FREEDEL', applied: false, refused: false, message: 'FREEDEL does not reduce the total of this order, so it was not used.' })
  })
  it('is compared with other discounts by what it saves on this order', () => {
    const fiveOff = code({ rule: { type: 'percent', percent: 5, cap: null } })
    // 5% of ₹849 is ₹43; its delivery costs ₹79.
    const free = decide([line(1, 849)], [FREE], { code: 'FREEDEL', standing: standing(fiveOff) }, NOW, delivered)
    expect(free.applied).toMatchObject({ kind: 'offer', label: 'Free delivery on orders of ₹799 or more', amount: 0, delivery: rupees(79), saves: rupees(79) })
    expect(free.applied!.byLine.size).toBe(0)
    expect(free.code?.message).toBe('Free delivery on orders of ₹799 or more saves you more, so FREEDEL was not used.')
    const twenty = code({ rule: { type: 'percent', percent: 20, cap: null } })
    expect(decide([line(1, 849)], [FREE], { code: 'FREEDEL', standing: standing(twenty) }, NOW, delivered).applied).toMatchObject({ kind: 'code', amount: rupees(170), delivery: 0 })
  })
  it.each<[string, DiscountLine[], Discount[], OrderTerms, string]>([
    ['free already', [line(1, 1_199)], [], delivered, 'Delivery on this order is already free, so FREEDEL was not used.'],
    ['express', [line(1, 849)], [], { ...delivered, express: true }, 'FREEDEL makes standard delivery free, so it is not included with express delivery.'],
    ['an offer that saves more', [line(1, 849), line(2, 849)], [terms({ rule: { type: 'bundle', quantity: 2, price: rupees(899) } })], delivered, 'Any 2 shirts for ₹899 saves you more, so FREEDEL was not used.'],
  ])('says why a code for free delivery takes nothing off: %s', (_, bag, offers, way, expected) => {
    const decision = decide(bag, offers, { code: 'FREEDEL', standing: standing(code({ rule: { type: 'delivery' } })) }, NOW, way)
    expect(decision.code).toEqual({ code: 'FREEDEL', applied: false, refused: false, message: expected })
    expect(voiceProblems(expected)).toEqual([])
  })
  it('refuses a code for free delivery only for what it asks for, never for the items', () => {
    const conditional = standing(code({ rule: { type: 'delivery' }, minimumGoods: rupees(799) }))
    expect(refusal(conditional, [line(1, 849, 1, OXFORD, true)], NOW)).toBeNull()
    expect(refusal(conditional, [line(1, 699)], NOW)).toBe('This code applies to orders of ₹799 or more. Add items worth ₹100 to use it.')
  })
  it('says how much more brings free delivery by an offer', () => {
    expect(freeDeliveryShort([FREE], [line(1, 699)], NOW, 0, delivered)).toBe(rupees(100))
    expect(freeDeliveryShort([FREE], [line(1, 849)], NOW, 0, delivered)).toBeNull()
    expect(freeDeliveryShort([FREE], [line(1, 699)], NOW, rupees(100), delivered)).toBeNull()
    // It is said once, in that line: not as an offer to reach as well.
    expect(nextOffer([FREE], [line(1, 699)], NOW, 0, delivered)).toBeNull()
  })
})

describe('a discount for paying online', () => {
  const ONLINE = terms({ id: 3, goods: 'items', categoryIds: [], onlineOnly: true, rule: { type: 'percent', percent: 5, cap: null } })
  const PAIR = [line(1, 999), line(2, 1_199, 1, LINEN)]

  it('applies to an order paid online and not in cash, where the next best takes its place', () => {
    expect(decide(PAIR, [ONLINE], null, NOW).applied).toMatchObject({ amount: rupees(110), onlineOnly: true, label: '5% off your order when you pay online' })
    expect(decide(PAIR, [ONLINE], null, NOW, { inCash: true }).applied).toBeNull()
    const twenty = { ...ONLINE, rule: { type: 'percent' as const, percent: 20, cap: null } }
    expect(decide(PAIR, [ANY_TWO, twenty], null, NOW).applied?.id).toBe(3)
    expect(decide(PAIR, [ANY_TWO, twenty], null, NOW, { inCash: true }).applied?.id).toBe(1)
  })
  it('says that a code is for paying online while it applies, and why it does not with cash on delivery', () => {
    const entered = { code: 'ONLINE5', standing: standing({ ...ONLINE, kind: 'code', code: 'ONLINE5' }) }
    expect(decide(PAIR, [], entered, NOW).code).toEqual({ code: 'ONLINE5', applied: true, refused: false, message: '5% off your order when you pay online.' })
    expect(decide(PAIR, [], entered, NOW, { inCash: true }).code).toEqual({ code: 'ONLINE5', applied: false, refused: false, message: 'ONLINE5 applies only when you pay online, so it is not included with cash on delivery.' })
  })
  it('says what a code gives and to whom, until when it is valid and how often it can be used, once it is entered and applies', () => {
    const message = (discount: Partial<Discount>, limits: Partial<CodeStanding>) => decide([line(1, 999)], [], { code: 'WELCOME10', standing: standing({ ...WELCOME, ...discount }, limits) }, NOW).code?.message
    const welcome = '10% off your first order, up to ₹200'
    expect(message({}, {})).toBe(`${welcome}.`)
    expect(message({}, { customerLimit: 1 })).toBe(`${welcome}. One use per customer.`)
    expect(message({ endsAt: AFTER_THE_26TH }, { customerLimit: 1 })).toBe(`${welcome}. Valid until Saturday 26 December. One use per customer.`)
    expect(message({ endsAt: AFTER_THE_26TH, onlineOnly: true }, {})).toBe(`${welcome}, when you pay online. Valid until Saturday 26 December.`)
  })
  it('is told at checkout as cash on delivery leaves it out', () => {
    const told = (over: Partial<Discount>) => leftOutInCash(decide(PAIR, [{ ...ONLINE, ...over }], null, NOW).applied)
    expect(told({})).toBe('5% off your order applies only when you pay online, so it is not included with cash on delivery.')
    expect(told({ rule: { type: 'percent', percent: 5, cap: rupees(100) } })).toBe('5% off your order, up to ₹100, applies only when you pay online, so it is not included with cash on delivery.')
    expect(leftOutInCash({ code: 'ONLINE5', label: '5% off your order when you pay online', onlineOnly: true })).toBe('Code ONLINE5 applies only when you pay online, so it is not included with cash on delivery.')
    expect(leftOutInCash(decide(PAIR, [ANY_TWO], null, NOW).applied)).toBeNull()
    expect(leftOutInCash(null)).toBeNull()
  })
  it('is told in the bag with its condition, and not while cash is the only way to pay', () => {
    const three = { ...ONLINE, goods: 'shirts', rule: { type: 'multibuy' as const, quantity: 3, percent: 10 } }
    expect(nextOffer([three], [line(1, 999, 2)], NOW)).toBe('Add 1 more to get 10% off your shirts when you pay online.')
    expect(nextOffer([three], [line(1, 999, 2)], NOW, 0, { inCash: true })).toBeNull()
  })
})

describe('why a code takes nothing off', () => {
  const BAG = [line(1, 999)]
  const ends = new Date('2027-01-04T00:00:00+05:30')
  it.each<[string, CodeStanding | null, DiscountLine[], Date, string | null]>([
    ['unknown', null, BAG, NOW, 'This code is not recognised. Please check it and try again.'],
    ['ended', standing({ ...WELCOME, endsAt: ends }), BAG, new Date('2027-01-04T09:00:00+05:30'), 'This code expired on Sunday 3 January.'],
    ['on its last evening', standing({ ...WELCOME, endsAt: ends }), BAG, new Date('2027-01-03T23:59:00+05:30'), null],
    ['switched off', standing(WELCOME, { active: false }), BAG, NOW, 'This code is currently unavailable.'],
    ['ended in the evening', standing({ ...WELCOME, endsAt: new Date('2027-01-03T18:00:00+05:30') }), BAG, new Date('2027-01-03T20:00:00+05:30'), 'This code expired on Sunday 3 January at 6 pm.'],
    ['not begun', standing({ ...WELCOME, startsAt: ends }), BAG, NOW, 'This code can be used from Monday 4 January 2027.'],
    ['not begun, on its first day', standing({ ...WELCOME, startsAt: new Date('2026-12-21T18:00:00+05:30') }), BAG, NOW, 'This code can be used from Monday 21 December at 6 pm.'],
    ['used up', standing(WELCOME, { uses: 100, totalLimit: 100 }), BAG, NOW, 'This code has been fully redeemed and is no longer available.'],
    ['used by this customer', standing({ ...WELCOME, firstOrderOnly: false }, { customerUses: 1, customerLimit: 1 }), BAG, NOW, 'You have already used this code.'],
    ['a later order', standing(WELCOME, { hasOrdered: true }), BAG, NOW, 'This code is valid on your first order only.'],
    ['only Sale items', standing(WELCOME), [line(1, 899, 1, OXFORD, true)], NOW, 'This code does not apply to Sale items.'],
    ['another category', standing(terms({ kind: 'code', code: 'LINEN15', goods: 'linen shirts', categoryIds: [LINEN], rule: { type: 'percent', percent: 15, cap: null } })), BAG, NOW, 'This code applies to linen shirts only.'],
    ['below its minimum', standing({ ...WELCOME, firstOrderOnly: false, minimumGoods: rupees(1_999) }), BAG, NOW, 'This code applies to orders of ₹1,999 or more. Add items worth ₹1,000 to use it.'],
    ['too few items', standing(terms({ kind: 'code', code: 'THREE', rule: { type: 'multibuy', quantity: 3, percent: 10 } })), BAG, NOW, 'This code applies to 3 or more shirts. Add 2 more to use it.'],
    ['too few for a price', standing(terms({ kind: 'code', code: 'PAIR', rule: { type: 'bundle', quantity: 2, price: rupees(1_799) } })), BAG, NOW, 'This code applies to any 2 shirts. Add 1 more to use it.'],
    ['too few for one free', standing(terms({ kind: 'code', code: 'THIRD', rule: { type: 'getfree', buy: 2, free: 1 } })), BAG, NOW, 'This code applies to 3 or more shirts. Add 2 more to use it.'],
    ['other products', standing(terms({ kind: 'code', code: 'CHOSEN', goods: 'eligible items', categoryIds: [], productIds: [77], rule: { type: 'percent', percent: 15, cap: null } })), BAG, NOW, 'This code does not apply to the items in your bag.'],
    ['nothing to save', standing(terms({ kind: 'code', code: 'PAIR', rule: { type: 'bundle', quantity: 2, price: rupees(1_799) } })), [line(1, 699, 2)], NOW, 'This code does not reduce the price of the items in your bag.'],
  ])('%s', (_, given, bag, now, expected) => {
    const message = refusal(given, bag, now)
    expect(message).toBe(expected)
    if (message) expect(voiceProblems(message)).toEqual([])
  })
})

describe('a discount in words', () => {
  it.each<[Partial<Discount> & Pick<Discount, 'rule'>, string]>([
    [{ rule: { type: 'bundle', quantity: 2, price: rupees(1_799) } }, 'Any 2 shirts for ₹1,799'],
    [{ rule: { type: 'multibuy', quantity: 3, percent: 10 } }, '10% off 3 or more shirts'],
    [{ rule: { type: 'percent', percent: 15, cap: null }, goods: 'linen shirts', categoryIds: [LINEN] }, '15% off linen shirts'],
    [{ rule: { type: 'percent', percent: 10, cap: rupees(200) }, categoryIds: [], firstOrderOnly: true }, '10% off your first order, up to ₹200'],
    [{ rule: { type: 'percent', percent: 10, cap: null }, categoryIds: [], minimumGoods: rupees(1_999) }, '10% off orders of ₹1,999 or more'],
    [{ rule: { type: 'amount', amount: rupees(200) }, categoryIds: [], minimumGoods: rupees(1_999) }, '₹200 off orders of ₹1,999 or more'],
    [{ rule: { type: 'amount', amount: rupees(200) }, minimumGoods: rupees(1_999) }, '₹200 off shirts on orders of ₹1,999 or more'],
    [{ rule: { type: 'percent', percent: 10, cap: null }, categoryIds: [], firstOrderOnly: true, minimumGoods: rupees(999) }, '10% off your first order of ₹999 or more'],
    [{ rule: { type: 'percent', percent: 10, cap: null }, categoryIds: [] }, '10% off your order'],
    [{ rule: { type: 'percent', percent: 10, cap: null }, goods: 'eligible items', categoryIds: [], productIds: [1, 2] }, '10% off eligible items'],
    [{ rule: { type: 'getfree', buy: 2, free: 1 } }, 'Buy 2 shirts, get 1 free'],
    [{ rule: { type: 'getfree', buy: 3, free: 2 }, minimumGoods: rupees(1_999) }, 'Buy 3 shirts, get 2 free on orders of ₹1,999 or more'],
    [{ rule: { type: 'getfree', buy: 1, free: 1 } }, 'Buy 1, get 1 free on shirts'],
    [{ rule: { type: 'getfree', buy: 1, free: 1 }, firstOrderOnly: true }, 'Buy 1, get 1 free on shirts, on your first order'],
    [{ rule: { type: 'delivery' }, categoryIds: [] }, 'Free delivery'],
    [{ rule: { type: 'delivery' }, categoryIds: [], minimumGoods: rupees(799) }, 'Free delivery on orders of ₹799 or more'],
    [{ rule: { type: 'delivery' }, categoryIds: [], firstOrderOnly: true }, 'Free delivery on your first order'],
    [{ rule: { type: 'percent', percent: 5, cap: null }, categoryIds: [], onlineOnly: true }, '5% off your order when you pay online'],
    [{ rule: { type: 'percent', percent: 5, cap: rupees(200) }, categoryIds: [], onlineOnly: true }, '5% off your order, up to ₹200, when you pay online'],
    [{ rule: { type: 'bundle', quantity: 2, price: rupees(1_799) }, onlineOnly: true }, 'Any 2 shirts for ₹1,799 when you pay online'],
  ])('%#', (over, label) => {
    expect(discountLabel(terms(over))).toBe(label)
    expect(voiceProblems(label)).toEqual([])
  })
  it('names an order’s discount by its code, or by the offer', () => {
    expect(discountRowLabel({ code: 'WELCOME10', label: '10% off your first order, up to ₹200' })).toBe('Code WELCOME10')
    expect(discountRowLabel({ code: null, label: 'Any 2 shirts for ₹1,799' })).toBe('Any 2 shirts for ₹1,799')
  })
})

describe('what else holds for a discount', () => {
  it.each<[string, Partial<Discount>, number | null, string | null]>([
    ['neither an end nor a limit', {}, null, null],
    ['a last day', { endsAt: AFTER_THE_26TH }, null, 'Valid until Saturday 26 December.'],
    ['a last hour', { endsAt: new Date('2026-12-26T18:00:00+05:30') }, null, 'Valid until Saturday 26 December at 6 pm.'],
    ['the end of the year', { endsAt: new Date('2027-01-01T00:00:00+05:30') }, null, 'Valid until Thursday 31 December.'],
    ['a day of another year', { endsAt: new Date('2027-01-04T00:00:00+05:30') }, null, 'Valid until Sunday 3 January 2027.'],
    ['one use each', {}, 1, 'One use per customer.'],
    ['a few uses each', {}, 3, 'Up to 3 uses per customer.'],
    ['both', { endsAt: AFTER_THE_26TH }, 1, 'Valid until Saturday 26 December. One use per customer.'],
    // Nobody places a first order twice, whatever the limit says.
    ['a first order', { firstOrderOnly: true }, 3, 'One use per customer.'],
  ])('%s', (_, over, customerLimit, expected) => {
    const said = discountConditions({ ...ANY_TWO, ...over, customerLimit }, NOW)
    expect(said).toBe(expected)
    if (said) expect(voiceProblems(said)).toEqual([])
  })
  it('is, of an offer in the bag, only its end: a code says its own when it is entered', () => {
    expect(offerEnds({ ...ANY_TWO, endsAt: AFTER_THE_26TH }, NOW)).toBe('Offer valid until Saturday 26 December.')
    expect(offerEnds(ANY_TWO, NOW)).toBeNull()
    expect(offerEnds({ ...WELCOME, endsAt: AFTER_THE_26TH }, NOW)).toBeNull()
    expect(offerEnds(null, NOW)).toBeNull()
  })
})

describe('offers told before they apply', () => {
  it('says how many more are needed, only when a saving would come', () => {
    expect(nextOffer([ANY_TWO], [line(1, 999)], NOW)).toBe('Add 1 more to get any 2 shirts for ₹1,799.')
    expect(nextOffer([ANY_TWO], [line(1, 699, 1, CUBAN)], NOW)).toBeNull()
    expect(nextOffer([ANY_TWO], [line(1, 999, 2)], NOW, rupees(199))).toBeNull()
    expect(nextOffer([ANY_TWO], [line(1, 999, 3)], NOW, rupees(199))).toBe('Add 1 more to use the offer again: any 2 shirts for ₹1,799.')
    expect(nextOffer([ANY_TWO], [line(1, 999, 1, TSHIRTS)], NOW)).toBeNull()
    expect(nextOffer([ANY_TWO], [], NOW)).toBeNull()
  })
  it('counts items for a percentage off several, and money for a minimum', () => {
    const three = terms({ rule: { type: 'multibuy', quantity: 3, percent: 10 } })
    expect(nextOffer([three], [line(1, 999, 2)], NOW)).toBe('Add 1 more to get 10% off your shirts.')
    expect(nextOffer([three], [line(1, 999, 3)], NOW, rupees(300))).toBeNull()
    const over = terms({ categoryIds: [], goods: 'items', minimumGoods: rupees(1_999), rule: { type: 'amount', amount: rupees(200) } })
    expect(nextOffer([over], [line(1, 999)], NOW)).toBe('Add items worth ₹1,000 to get ₹200 off orders of ₹1,999 or more.')
    expect(nextOffer([over], [line(1, 999)], NOW, rupees(250))).toBeNull()
  })
  it('says until when the offer is valid', () => {
    const until = { endsAt: AFTER_THE_26TH }
    const over = terms({ ...until, categoryIds: [], goods: 'items', minimumGoods: rupees(1_999), rule: { type: 'amount', amount: rupees(200) } })
    expect(nextOffer([{ ...ANY_TWO, ...until }], [line(1, 999)], NOW)).toBe('Add 1 more to get any 2 shirts for ₹1,799. Offer valid until Saturday 26 December.')
    expect(nextOffer([{ ...ANY_TWO, ...until }], [line(1, 999, 3)], NOW, rupees(199))).toBe('Add 1 more to use the offer again: any 2 shirts for ₹1,799. Offer valid until Saturday 26 December.')
    expect(nextOffer([terms({ ...until, rule: { type: 'multibuy', quantity: 3, percent: 10 } })], [line(1, 999, 2)], NOW)).toBe('Add 1 more to get 10% off your shirts. Offer valid until Saturday 26 December.')
    expect(nextOffer([over], [line(1, 999)], NOW)).toBe('Add items worth ₹1,000 to get ₹200 off orders of ₹1,999 or more. Offer valid until Saturday 26 December.')
  })
  it('appears on the pages of products that can bring the saving, with its end', () => {
    expect(offersFor([ANY_TWO], { unitPrice: rupees(999), productId: 1, categoryId: OXFORD, onSale: false }, NOW)).toEqual([{ label: 'Any 2 shirts for ₹1,799', conditions: null }])
    expect(offersFor([{ ...ANY_TWO, endsAt: AFTER_THE_26TH }], { unitPrice: rupees(999), productId: 1, categoryId: OXFORD, onSale: false }, NOW)).toEqual([{ label: 'Any 2 shirts for ₹1,799', conditions: 'Valid until Saturday 26 December.' }])
    expect(offersFor([ANY_TWO], { unitPrice: rupees(699), productId: 1, categoryId: CUBAN, onSale: false }, NOW)).toEqual([])
    expect(offersFor([ANY_TWO], { unitPrice: rupees(999), productId: 1, categoryId: OXFORD, onSale: true }, NOW)).toEqual([])
    expect(offersFor([ANY_TWO], { unitPrice: rupees(1_199), productId: 1, categoryId: TSHIRTS, onSale: false }, NOW)).toEqual([])
    expect(offersFor([{ ...ANY_TWO, startsAt: new Date('2027-01-01') }], { unitPrice: rupees(999), productId: 1, categoryId: OXFORD, onSale: false }, NOW)).toEqual([])
  })
})

describe('the bag’s line for one more free', () => {
  const twoGetOne = terms({ rule: { type: 'getfree', buy: 2, free: 1 } })
  it.each<[DiscountLine[], number, string | null]>([
    [[line(1, 999, 2)], 0, 'Add 1 more to use the offer: buy 2 shirts, get 1 free.'],
    [[line(1, 999)], 0, 'Add 2 more to use the offer: buy 2 shirts, get 1 free.'],
    [[line(1, 999, 5)], 999, 'Add 1 more to use the offer again: buy 2 shirts, get 1 free.'],
    [[line(1, 999, 3)], 999, null],
  ])('%#', (bag, saved, expected) => {
    expect(nextOffer([twoGetOne], bag, NOW, rupees(saved))).toBe(expected)
    if (expected) expect(voiceProblems(expected)).toEqual([])
  })
})

describe('codes shown in the shop', () => {
  const FESTIVE = terms({ id: 10, kind: 'code', code: 'FESTIVE15', goods: 'items', categoryIds: [], minimumGoods: rupees(1_999), rule: { type: 'percent', percent: 15, cap: null } })
  const LINEN10 = terms({ id: 11, kind: 'code', code: 'LINEN10', goods: 'linen shirts', categoryIds: [LINEN], rule: { type: 'percent', percent: 10, cap: null } })
  const shown = [standing(LINEN10), standing(FESTIVE), standing(WELCOME)]
  const oxford = { unitPrice: rupees(1_049), productId: 1, categoryId: OXFORD, onSale: false }

  it('are told on the pages of the products they cover, in one line', () => {
    const told = codesOnProduct(shown, oxford, NOW)
    expect(told.map((one) => one.code)).toEqual(['WELCOME10', 'FESTIVE15'])
    expect(told.map(shownCodeLine)).toEqual(['Code WELCOME10: 10% off your first order, up to ₹200', 'Code FESTIVE15: 15% off orders of ₹1,999 or more'])
    expect(shownCodeLine({ code: 'PAIR', label: 'Any 2 shirts for ₹1,799' })).toBe('Code PAIR: any 2 shirts for ₹1,799')
    expect(codesOnProduct(shown, { ...oxford, categoryId: LINEN }, NOW).map((one) => one.code)).toEqual(['WELCOME10', 'FESTIVE15', 'LINEN10'])
    expect(codesOnProduct(shown, { ...oxford, onSale: true }, NOW)).toEqual([])
  })
  it('are told with their last day and how often each customer can use them, on the page and in the bag', () => {
    const limited = [standing({ ...FESTIVE, endsAt: AFTER_THE_26TH }, { customerLimit: 1 }), standing(WELCOME, { customerLimit: 1 }), standing(LINEN10, { customerLimit: 2 })]
    const conditions = ['One use per customer.', 'Valid until Saturday 26 December. One use per customer.', 'Up to 2 uses per customer.']
    expect(codesOnProduct(limited, { ...oxford, categoryId: LINEN }, NOW).map((one) => one.conditions)).toEqual(conditions)
    expect(codesInBag(limited, [line(1, 1_049, 1, LINEN)], NOW, { code: null, saves: 0 }).map((one) => one.conditions)).toEqual(conditions)
  })
  it.each<[string, Partial<CodeStanding>]>([
    ['switched off', { active: false }],
    ['used up', { uses: 5, totalLimit: 5 }],
    ['used by this customer', { customerUses: 1, customerLimit: 1 }],
    ['ended', { discount: { ...FESTIVE, endsAt: NOW } }],
    ['not begun', { discount: { ...FESTIVE, startsAt: new Date('2027-01-01') } }],
    ['for a first order, after one', { discount: { ...FESTIVE, firstOrderOnly: true }, hasOrdered: true }],
  ])('are told nowhere once they cannot be used: %s', (_, over) => {
    const codes = [standing(FESTIVE, over)]
    expect(codesOnProduct(codes, oxford, NOW)).toEqual([])
    expect(codesInBag(codes, [line(1, 1_999)], NOW, { code: null, saves: 0 })).toEqual([])
  })
  it('are listed in the bag while they would save more than it saves now, or will once it holds what they ask for', () => {
    const now = { code: null, saves: 0 }
    expect(codesInBag(shown, [line(1, 1_049)], NOW, now)).toEqual([
      { code: 'WELCOME10', label: '10% off your first order, up to ₹200', conditions: null },
      { code: 'FESTIVE15', label: '15% off orders of ₹1,999 or more', conditions: null },
    ])
    // 15% of ₹1,999 is ₹300: less than the ₹399 the offer saves already.
    expect(codesInBag(shown, [line(1, 999), line(2, 1_199, 1, LINEN)], NOW, { code: null, saves: rupees(399) })).toEqual([])
    // The code entered is shown above them.
    expect(codesInBag(shown, [line(1, 1_049)], NOW, { code: 'WELCOME10', saves: rupees(105) }).map((one) => one.code)).toEqual(['FESTIVE15'])
    expect(codesInBag(shown, [], NOW, now)).toEqual([])
  })
})

describe('codes and dates', () => {
  it('reads a code whatever the case and spaces', () => {
    expect(normaliseCode(' welcome 10 ')).toBe('WELCOME10')
    expect(CODE_PATTERN.test('WELCOME10')).toBe(true)
    expect(CODE_PATTERN.test('WE')).toBe(false)
    expect(CODE_PATTERN.test('WELCOME-10')).toBe(false)
  })
  it('runs from its start to the moment it ends', () => {
    const from = new Date('2026-12-21T00:00:00+05:30')
    const to = new Date('2026-12-22T00:00:00+05:30')
    expect(isRunning({ startsAt: from, endsAt: to }, from)).toBe(true)
    expect(isRunning({ startsAt: from, endsAt: to }, new Date(to.getTime() - 1))).toBe(true)
    expect(isRunning({ startsAt: from, endsAt: to }, to)).toBe(false)
    expect(hasEnded({ endsAt: null }, NOW)).toBe(false)
  })
})
