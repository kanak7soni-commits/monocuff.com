/** A bag priced whole (src/lib/bag-pricing.ts): the discount it gets the way it is delivered and paid for, its totals with it, and what is said of both. */

import { describe, expect, it } from 'vitest'
import { bagFigures, orderTerms, priceBag, type BagPricingLine, type DiscountChoices } from '@/lib/bag-pricing'
import type { CodeStanding, Discount } from '@/lib/discounts'
import { rupees } from '@/lib/money'
import { STARTING_RULES, type ShopRules } from '@/lib/shop-rules'

const NOW = new Date('2026-12-21T12:00:00+05:30')
const shirt = (key: number, price: number, quantity = 1): BagPricingLine => ({ key, unitPrice: rupees(price), quantity, productId: key, categoryId: 1, onSale: false, gstRule: { kind: 'apparel' } })

const offer = (id: number, rule: Discount['rule'], over: Partial<Discount> = {}): Discount => ({
  id,
  kind: 'offer',
  code: null,
  rule,
  goods: 'shirts',
  minimumGoods: 0,
  firstOrderOnly: false,
  onlineOnly: false,
  categoryIds: [],
  productIds: null,
  includesSale: false,
  startsAt: null,
  endsAt: null,
  ...over,
})
const percent = (id: number, off: number, over: Partial<Discount> = {}) => offer(id, { type: 'percent', percent: off, cap: null }, over)
const code = (typed: string, discount: Discount): CodeStanding => ({ discount: { ...discount, kind: 'code', code: typed }, active: true, uses: 0, totalLimit: null, customerUses: 0, customerLimit: null, hasOrdered: false })
const choices = (offers: Discount[], standing: CodeStanding | null = null): DiscountChoices => ({ offers, entered: standing ? { code: standing.discount.code!, standing } : null })
const online = percent(1, 5, { onlineOnly: true })
const freeDelivery = (minimum = 0) => offer(2, { type: 'delivery' }, { minimumGoods: rupees(minimum) })

describe('what a discount knows of the order', () => {
  it('is what its delivery would cost once the goods come to less', () => {
    const terms = orderTerms(STARTING_RULES)
    expect([rupees(998), rupees(999)].map(terms.deliveryFee!)).toEqual([rupees(79), 0])
    expect(orderTerms(STARTING_RULES, { delivery: 'express' })).toMatchObject({ express: true })
    expect(orderTerms(STARTING_RULES, { delivery: 'express' }).deliveryFee!(rupees(5_000))).toBe(rupees(149))
    const remote: ShopRules = { ...STARTING_RULES, remoteFee: rupees(199) }
    // A remote PIN code has a fee of its own below the same threshold.
    expect([rupees(998), rupees(999)].map(orderTerms(remote, { remote: true }).deliveryFee!)).toEqual([rupees(199), 0])
  })

  it('is whether it is paid in cash: as chosen, and online until then, unless cash is all the shop takes', () => {
    for (const payment of ['upi', 'card', 'netbanking', 'bank'] as const) expect(orderTerms(STARTING_RULES, { payment }).inCash, payment).toBe(false)
    for (const payment of ['cod', 'cash'] as const) expect(orderTerms(STARTING_RULES, { payment }).inCash, payment).toBe(true)
    expect(orderTerms(STARTING_RULES).inCash).toBe(false)
    expect(orderTerms({ ...STARTING_RULES, payMethods: ['cod'] }).inCash).toBe(true)
  })
})

describe('a bag priced', () => {
  it('gives each line its share, and the totals of all of them', () => {
    const { applied, lines, totals } = priceBag([shirt(1, 1_199), shirt(2, 1_099)], choices([percent(1, 15)]), STARTING_RULES, { now: NOW })
    expect(applied).toMatchObject({ amount: rupees(345), saves: rupees(345) })
    expect(lines.map((line) => line.discount)).toEqual([180_01, 164_99])
    expect(totals).toMatchObject({ subtotal: rupees(2_298), discount: rupees(345), deliveryFee: 0, total: rupees(1_953) })
  })

  it('leaves out a discount that would cost more in delivery than it takes off', () => {
    // ₹50 off ₹999 leaves ₹949, below the free delivery threshold: ₹79 of delivery comes back.
    const { applied, totals } = priceBag([shirt(1, 999)], choices([percent(1, 5)]), STARTING_RULES, { now: NOW })
    expect(applied).toBeNull()
    expect(totals).toMatchObject({ discount: 0, deliveryFee: 0, total: rupees(999) })
    // ₹100 off is worth more than the fee, and is given with it.
    expect(priceBag([shirt(1, 999)], choices([percent(1, 10)]), STARTING_RULES, { now: NOW })).toMatchObject({ applied: { amount: rupees(100), saves: rupees(21) }, totals: { deliveryFee: rupees(79), total: rupees(978) } })
  })

  it('weighs free delivery by the fee it takes away', () => {
    const small = priceBag([shirt(1, 849)], choices([percent(1, 5), freeDelivery(799)]), STARTING_RULES, { now: NOW })
    expect(small).toMatchObject({ applied: { delivery: rupees(79), amount: 0 }, totals: { deliveryFee: 0, deliveryDiscount: rupees(79), discount: 0, total: rupees(849) } })
    // A tenth of the shirt is ₹85: more than the fee.
    expect(priceBag([shirt(1, 849)], choices([percent(1, 10), freeDelivery(799)]), STARTING_RULES, { now: NOW })).toMatchObject({ applied: { delivery: 0, amount: rupees(85) }, totals: { deliveryFee: rupees(79) } })
    // Express delivery is paid for: the code says that it is for standard delivery.
    const express = priceBag([shirt(1, 849)], choices([], code('FREEDEL', freeDelivery())), STARTING_RULES, { delivery: 'express', now: NOW })
    expect(express).toMatchObject({ applied: null, code: { applied: false, refused: false, message: 'FREEDEL makes standard delivery free, so it is not included with express delivery.' }, totals: { deliveryFee: rupees(149), deliveryDiscount: 0 } })
  })

  it('gives a discount for paying online only to an order paid online', () => {
    const paid = (payment: 'upi' | 'cod') => priceBag([shirt(1, 1_199)], choices([online]), STARTING_RULES, { payment, now: NOW }).totals
    expect(paid('upi')).toMatchObject({ discount: rupees(60), codFee: 0, total: rupees(1_139) })
    expect(paid('cod')).toMatchObject({ discount: 0, codFee: rupees(49), total: rupees(1_248) })
  })
})

describe('the amount that brings free delivery', () => {
  it('does so with any item of that price or more, whatever discounts are running', () => {
    let seed = 11
    const random = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return Math.floor((seed / 2_147_483_648) * below)
    }
    const rule = (): Discount['rule'] =>
      (
        [
          { type: 'percent', percent: 5 + random(30), cap: null },
          { type: 'percent', percent: 5 + random(30), cap: rupees(100 + random(300)) },
          { type: 'amount', amount: rupees(50 * (1 + random(12))) },
          { type: 'bundle', quantity: 2, price: rupees(900 + random(1_000)) },
          { type: 'multibuy', quantity: 2 + random(2), percent: 10 + random(10) },
          { type: 'getfree', buy: 1 + random(2), free: 1 },
          { type: 'delivery' },
        ] as const
      )[random(7)]!
    const any = (id: number) => offer(id, rule(), { minimumGoods: random(2) ? rupees(100 * (3 + random(20))) : 0, includesSale: random(2) === 0, categoryIds: random(3) ? [] : [1] })
    let told = 0
    for (let round = 0; round < 400; round++) {
      const lines = Array.from({ length: 1 + random(3) }, (_, i) => ({ ...shirt(i + 1, 199 + 50 * random(18), 1 + random(2)), categoryId: 1 + random(2), onSale: random(5) === 0 }))
      const given = choices(Array.from({ length: random(3) }, (_, i) => any(i + 1)), random(2) ? code('CODE', any(9)) : null)
      const more = bagFigures(lines, { ...given, shown: [] }, STARTING_RULES, { now: NOW }).totals.freeDeliveryShortfall
      if (!more) continue
      told++
      const dearest = lines.reduce((top, line) => (line.unitPrice > top.unitPrice ? line : top))
      for (let price = more; price < more + rupees(2_500); price += rupees(61)) {
        for (const item of [dearest, { ...dearest, productId: -1, categoryId: -1, onSale: true }]) {
          const { deliveryFee } = priceBag([...lines, { ...item, key: 99, unitPrice: price, quantity: 1 }], given, STARTING_RULES, { now: NOW }).totals
          expect(deliveryFee, JSON.stringify({ lines, given, more, price })).toBe(0)
        }
      }
    }
    expect(told).toBeGreaterThan(80)
  })
})

describe('what the bag says', () => {
  const figures = (lines: BagPricingLine[], given: Partial<DiscountChoices & { shown: CodeStanding[] }>, rules: ShopRules = STARTING_RULES, options = {}) =>
    bagFigures(lines, { offers: [], entered: null, shown: [], ...given }, rules, { now: NOW, ...options })

  it('names the discount as its row does, with what it takes off the goods', () => {
    expect(figures([shirt(1, 1_199)], { offers: [online] })).toMatchObject({
      discount: { code: null, label: '5% off your order when you pay online', amount: rupees(60), ends: null },
      leftOutInCash: '5% off your order applies only when you pay online, so it is not included with cash on delivery.',
    })
    // Free delivery takes nothing off the goods: it is said under Delivery.
    expect(figures([shirt(1, 849)], { entered: { code: 'FREEDEL', standing: code('FREEDEL', freeDelivery()) } })).toMatchObject({ discount: { code: 'FREEDEL', label: 'Code FREEDEL', amount: 0 }, leftOutInCash: null })
  })

  it('says until when the offer it holds is valid; a code says so itself', () => {
    const until = { endsAt: new Date('2026-12-27T00:00:00+05:30') }
    expect(figures([shirt(1, 1_199)], { offers: [percent(1, 10, until)] })).toMatchObject({ discount: { label: '10% off your order', ends: 'Offer valid until Saturday 26 December.' }, code: null })
    expect(figures([shirt(1, 1_199)], { entered: { code: 'TEN', standing: code('TEN', percent(1, 10, until)) } })).toMatchObject({ discount: { label: 'Code TEN', ends: null }, code: { applied: true, message: '10% off your order. Valid until Saturday 26 December.' } })
  })

  it('tells the nearer way to free delivery: the offer’s, or the shop’s own', () => {
    // ₹799 by the offer, ₹999 by the shop.
    expect(figures([shirt(1, 699)], { offers: [freeDelivery(799)] }).totals.freeDeliveryShortfall).toBe(rupees(100))
    expect(figures([shirt(1, 699)], { offers: [freeDelivery(1_499)] }).totals.freeDeliveryShortfall).toBe(rupees(300))
    expect(figures([shirt(1, 699)], {}).totals.freeDeliveryShortfall).toBe(rupees(300))
    // Nothing more once delivery is free.
    expect(figures([shirt(1, 849)], { offers: [freeDelivery(799)] }).totals.freeDeliveryShortfall).toBe(0)
  })

  it('says until when the offer that would bring free delivery is valid, and nothing of the shop’s own threshold', () => {
    const told = (offers: Discount[], price = 699) => {
      const { totals, freeDeliveryEnds } = figures([shirt(1, price)], { offers })
      return [totals.freeDeliveryShortfall, freeDeliveryEnds]
    }
    const until = (minimum: number, endsAt = '2026-12-27T00:00:00+05:30') => ({ ...freeDelivery(minimum), endsAt: new Date(endsAt) })
    expect(told([until(799)])).toEqual([rupees(100), 'Offer valid until Saturday 26 December.'])
    expect(told([until(799, '2026-12-21T18:00:00+05:30')])).toEqual([rupees(100), 'Offer valid until Monday 21 December at 6 pm.'])
    expect(told([freeDelivery(799)])).toEqual([rupees(100), null])
    // From ₹999 every order is delivered free, whatever is on offer.
    expect(told([])).toEqual([rupees(300), null])
    for (const minimum of [999, 1_499]) expect(told([until(minimum)])).toEqual([rupees(300), null])
    // A discount that would take the offer's place leaves the shop's threshold to bring it.
    expect(told([until(799), percent(5, 11)])[1]).toBeNull()
    // Once the offer applies, its end is said under the total.
    expect(told([until(799)], 849)).toEqual([0, null])
  })

  it('names an amount that really brings free delivery, with the discount worked out again', () => {
    const more = (lines: BagPricingLine[], given: Parameters<typeof figures>[1]) => figures(lines, given).totals.freeDeliveryShortfall
    const deliveredWith = (lines: BagPricingLine[], price: number, given: Parameters<typeof figures>[1]) => figures([...lines, shirt(99, price)], given).totals.deliveryFee === 0
    const bag = [shirt(1, 1_000)]
    const ten = { entered: { code: 'TEN', standing: code('TEN', percent(3, 10)) } }
    // ₹900 after the code: ₹99 short, but a tenth comes off what is added too.
    expect(deliveredWith(bag, 99, ten)).toBe(false)
    expect(more(bag, ten)).toBe(rupees(110))
    expect(deliveredWith(bag, 110, ten)).toBe(true)
    expect(deliveredWith(bag, 109, ten)).toBe(false)
    // A percentage up to a most: once it is reached, nothing comes off what is added.
    const capped = { entered: { code: 'CAP', standing: code('CAP', offer(3, { type: 'percent', percent: 50, cap: rupees(200) })) } }
    expect(more([shirt(1, 1_100)], capped)).toBe(rupees(99))
    // The third shirt of three is free while it is the lowest priced: ₹199 more would bring nothing.
    const third = { offers: [offer(4, { type: 'getfree', buy: 2, free: 1 })] }
    expect(more([shirt(1, 400), shirt(2, 400)], third)).toBe(rupees(599))
    // ₹5 would bring it, but no item of ₹80 to ₹498 does: that one is the free one. From ₹499 every one does.
    expect(deliveredWith([shirt(1, 500), shirt(2, 494)], 5, third)).toBe(true)
    expect(deliveredWith([shirt(1, 500), shirt(2, 494)], 498, third)).toBe(false)
    expect(more([shirt(1, 500), shirt(2, 494)], third)).toBe(rupees(499))
    // ₹300 more brings it, and the next shirt brings ₹500 off with it, which takes it away again: ₹800 always brings it.
    const fiveHundred = { entered: { code: 'FIVE', standing: code('FIVE', offer(6, { type: 'amount', amount: rupees(500) }, { minimumGoods: rupees(1_000) })) } }
    expect(deliveredWith([shirt(1, 699)], 300, fiveHundred)).toBe(true)
    expect(deliveredWith([shirt(1, 699)], 699, fiveHundred)).toBe(false)
    expect(more([shirt(1, 699)], fiveHundred)).toBe(rupees(800))
    // With a small fee it is, and nothing near ₹25 brings free delivery: the bag does not speak of it.
    expect(figures([shirt(1, 487), shirt(2, 487)], third, { ...STARTING_RULES, standardFee: rupees(20) }).totals).toMatchObject({ deliveryFee: rupees(20), freeDeliveryShortfall: 0 })
    // Never part of a rupee.
    expect(figures([{ ...shirt(1, 0), unitPrice: 849_50 }], {}).totals.freeDeliveryShortfall).toBe(rupees(150))
    // Free delivery by an offer, which another offer would take the place of: the shop's own threshold is what counts.
    const either = { offers: [freeDelivery(799), percent(5, 11)] }
    const amount = more([shirt(1, 699)], either)
    expect(amount).toBeGreaterThan(rupees(300))
    expect(deliveredWith([shirt(1, 699)], amount / 100, either)).toBe(true)
  })

  it('offers the codes shown in the shop that save more than the bag saves now, without the one entered', () => {
    const [ten, five] = [code('TEN', percent(3, 10)), code('FIVE', percent(4, 5))]
    expect(figures([shirt(1, 1_199)], { shown: [ten, five] }).codes.map((one) => one.code)).toEqual(['TEN', 'FIVE'])
    expect(figures([shirt(1, 1_199)], { shown: [ten, five], entered: { code: 'FIVE', standing: five } }).codes.map((one) => one.code)).toEqual(['TEN'])
    expect(figures([shirt(1, 1_199)], { shown: [ten, five], entered: { code: 'TEN', standing: ten } }).codes).toEqual([])
    // Paid in cash, a code for paying online is not among them.
    const upi = code('UPI5', percent(5, 5, { onlineOnly: true }))
    expect(figures([shirt(1, 1_199)], { shown: [upi] }, STARTING_RULES, { payment: 'cod' }).codes).toEqual([])
  })
})
