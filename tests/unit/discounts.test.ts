/** Discount codes and offers (src/lib/discounts.ts): coverage, savings to the paisa, which one applies, and what the customer reads. */

import { describe, expect, it } from 'vitest'
import {
  bestOffer,
  CODE_PATTERN,
  coversItem,
  decide,
  discountLabel,
  discountRowLabel,
  hasEnded,
  isRunning,
  nextOffer,
  normaliseCode,
  offersFor,
  paidForUnits,
  refusal,
  savingOf,
  share,
  unitPrices,
  UNKNOWN_CODE,
  type CodeStanding,
  type Discount,
  type DiscountLine,
} from '@/lib/discounts'
import { rupees } from '@/lib/money'
import { voiceProblems } from '../voice'

const NOW = new Date('2026-12-21T12:00:00+05:30')
const OXFORD = 1
const LINEN = 2
const CUBAN = 3
const TSHIRTS = 6
const SHIRTS = [OXFORD, LINEN, CUBAN, 4, 5]

const line = (key: number, price: number, quantity = 1, categoryId = OXFORD, onSale = false): DiscountLine => ({ key, unitPrice: rupees(price), quantity, categoryId, onSale })

const terms = (over: Partial<Discount> & Pick<Discount, 'rule'>): Discount => ({
  id: 1,
  kind: 'offer',
  code: null,
  goods: 'shirts',
  minimumGoods: 0,
  firstOrderOnly: false,
  categoryIds: SHIRTS,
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
    expect(coversItem(ANY_TWO, { categoryId: OXFORD, onSale: false })).toBe(true)
    expect(coversItem(ANY_TWO, { categoryId: OXFORD, onSale: true })).toBe(false)
    expect(coversItem({ ...ANY_TWO, includesSale: true }, { categoryId: OXFORD, onSale: true })).toBe(true)
    expect(coversItem(ANY_TWO, { categoryId: TSHIRTS, onSale: false })).toBe(false)
    expect(coversItem(WELCOME, { categoryId: TSHIRTS, onSale: false })).toBe(true)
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
  it('adds up across lines whatever the bag', () => {
    const rules: Discount['rule'][] = [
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
    expect(decision.code).toEqual({ code: 'WELCOME10', applied: true, refused: false, message: null })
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

describe('why a code takes nothing off', () => {
  const BAG = [line(1, 999)]
  const ends = new Date('2027-01-04T00:00:00+05:30')
  it.each<[string, CodeStanding | null, DiscountLine[], Date, string | null]>([
    ['unknown', null, BAG, NOW, 'This code is not recognised. Please check it and try again.'],
    ['ended', standing({ ...WELCOME, endsAt: ends }), BAG, new Date('2027-01-04T09:00:00+05:30'), 'This code expired on Sunday 3 January.'],
    ['on its last evening', standing({ ...WELCOME, endsAt: ends }), BAG, new Date('2027-01-03T23:59:00+05:30'), null],
    ['switched off', standing(WELCOME, { active: false }), BAG, NOW, 'This code is currently unavailable.'],
    ['not begun', standing({ ...WELCOME, startsAt: ends }), BAG, NOW, 'This code can be used from Monday 4 January.'],
    ['used up', standing(WELCOME, { uses: 100, totalLimit: 100 }), BAG, NOW, 'This code has been fully redeemed and is no longer available.'],
    ['used by this customer', standing({ ...WELCOME, firstOrderOnly: false }, { customerUses: 1, customerLimit: 1 }), BAG, NOW, 'You have already used this code.'],
    ['a later order', standing(WELCOME, { hasOrdered: true }), BAG, NOW, 'This code is valid on your first order only.'],
    ['only Sale items', standing(WELCOME), [line(1, 899, 1, OXFORD, true)], NOW, 'This code does not apply to Sale items.'],
    ['another category', standing(terms({ kind: 'code', code: 'LINEN15', goods: 'linen shirts', categoryIds: [LINEN], rule: { type: 'percent', percent: 15, cap: null } })), BAG, NOW, 'This code applies to linen shirts only.'],
    ['below its minimum', standing({ ...WELCOME, firstOrderOnly: false, minimumGoods: rupees(1_999) }), BAG, NOW, 'This code applies to orders of ₹1,999 or more. Add items worth ₹1,000 to use it.'],
    ['too few items', standing(terms({ kind: 'code', code: 'THREE', rule: { type: 'multibuy', quantity: 3, percent: 10 } })), BAG, NOW, 'This code applies to 3 or more shirts. Add 2 more to use it.'],
    ['too few for a price', standing(terms({ kind: 'code', code: 'PAIR', rule: { type: 'bundle', quantity: 2, price: rupees(1_799) } })), BAG, NOW, 'This code applies to any 2 shirts. Add 1 more to use it.'],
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
  ])('%#', (over, label) => {
    expect(discountLabel(terms(over))).toBe(label)
    expect(voiceProblems(label)).toEqual([])
  })
  it('names an order’s discount by its code, or by the offer', () => {
    expect(discountRowLabel({ code: 'WELCOME10', label: '10% off your first order, up to ₹200' })).toBe('Code WELCOME10')
    expect(discountRowLabel({ code: null, label: 'Any 2 shirts for ₹1,799' })).toBe('Any 2 shirts for ₹1,799')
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
  it('appears on the pages of products that can bring the saving', () => {
    expect(offersFor([ANY_TWO], { unitPrice: rupees(999), categoryId: OXFORD, onSale: false }, NOW)).toEqual(['Any 2 shirts for ₹1,799'])
    expect(offersFor([ANY_TWO], { unitPrice: rupees(699), categoryId: CUBAN, onSale: false }, NOW)).toEqual([])
    expect(offersFor([ANY_TWO], { unitPrice: rupees(999), categoryId: OXFORD, onSale: true }, NOW)).toEqual([])
    expect(offersFor([ANY_TWO], { unitPrice: rupees(1_199), categoryId: TSHIRTS, onSale: false }, NOW)).toEqual([])
    expect(offersFor([{ ...ANY_TWO, startsAt: new Date('2027-01-01') }], { unitPrice: rupees(999), categoryId: OXFORD, onSale: false }, NOW)).toEqual([])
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
