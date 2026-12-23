import { describe, expect, it } from 'vitest'
import { newPriceOutcome } from '@/app/(admin)/admin/(office)/products/price-words'
import { STARTING_CLOTHING_GST } from '@/lib/gst'
import { changedPrice, NEW_PRICE_CHANGE, priceChangeOutcome, priceChangeProblem, readPriceChange, type PriceChange, type PricedForChange } from '@/lib/price-change'

const DAY = 86_400_000
const now = new Date('2026-12-01T06:00:00Z')
const change = (over: Partial<PriceChange> = {}): PriceChange => ({ direction: 'raise', by: { kind: 'percent', percent: 10 }, ending: 'rupee', ...over })
/** Rupees in, rupees out. */
const priced = (rupees: number, over: Partial<PriceChange> = {}) => changedPrice(rupees * 100, change(over)) / 100
const amount = (rupees: number) => ({ kind: 'amount' as const, amount: rupees * 100 })
const percent = (n: number) => ({ kind: 'percent' as const, percent: n })

/** At ₹999 for twenty days, ₹799 on sale for the twenty before. */
const SHIRT: PricedForChange = {
  regular: 999_00,
  price: 999_00,
  onSale: false,
  priorPrice: null,
  endsAt: null,
  next: null,
  gstRule: { kind: 'apparel' },
  history: [
    { price: 799_00, from: new Date(now.getTime() - 40 * DAY), until: new Date(now.getTime() - 20 * DAY) },
    { price: 999_00, from: new Date(now.getTime() - 20 * DAY), until: null },
  ],
}

describe('one change to several prices', () => {
  it('raises and lowers by a percentage or an amount, to the nearest rupee', () => {
    expect(priced(999)).toBe(1_099)
    expect(priced(1_049, { by: percent(7.5) })).toBe(1_128)
    expect(priced(999, { direction: 'lower' })).toBe(899)
    expect(priced(1_049, { direction: 'lower', by: amount(150) })).toBe(899)
    expect(priced(1_049, { by: amount(100) })).toBe(1_149)
    // Less than half a rupee is no change.
    expect(priced(40, { by: percent(1) })).toBe(40)
    expect(priced(40, { by: percent(1), ending: 'nine' })).toBe(40)
  })

  it('rounds to the nearest price ending in 9, and up only as far as that needs', () => {
    const nine = (rupees: number, over: Partial<PriceChange> = {}) => priced(rupees, { ending: 'nine', ...over })
    expect(nine(1_199)).toBe(1_319)
    expect(nine(1_000)).toBe(1_099)
    expect(nine(1_200)).toBe(1_319)
    // Two as near: the lower.
    expect(nine(1_000, { by: amount(104) })).toBe(1_099)
    expect(nine(1_000, { by: amount(105) })).toBe(1_109)
    expect(nine(999, { direction: 'lower' })).toBe(899)
    // Never back past what the price was: the next one the way it was going.
    expect(nine(1_000, { by: amount(1) })).toBe(1_009)
    expect(nine(999, { by: amount(1) })).toBe(1_009)
    expect(nine(1_006, { direction: 'lower', by: amount(1) })).toBe(999)
    expect(nine(1_009, { direction: 'lower', by: amount(1) })).toBe(999)
    for (let rupees = 100; rupees < 3_000; rupees += 7) {
      for (const by of [percent(1), percent(7.5), percent(33.33), amount(1), amount(49), amount(95)]) {
        const exact = { raise: priced(rupees, { by }), lower: priced(rupees, { direction: 'lower', by }) }
        const up = nine(rupees, { by })
        const down = nine(rupees, { direction: 'lower', by })
        expect(up % 10).toBe(9)
        expect(up).toBeGreaterThan(rupees)
        expect(up - exact.raise).toBeLessThan(10)
        expect(down).toBeLessThan(rupees)
        expect(down - exact.lower).toBeLessThan(5)
        if (down > 0) expect(down % 10).toBe(9)
      }
    }
  })

  it('refuses what a product’s own page refuses, and says why', () => {
    expect(priceChangeProblem(SHIRT, 1_099_00)).toBeNull()
    expect(priceChangeProblem({ ...SHIRT, regular: 0, price: 0 }, 0)).toContain('no price')
    expect(priceChangeProblem(SHIRT, -1_00)).toContain('below ₹1')
    expect(priceChangeProblem(SHIRT, 60_00_000_00)).toContain('more than ₹50,00,000')
    expect(priceChangeProblem(SHIRT, 999_00)).toContain('stay the same')
    // A sale price, running or set to start, stays below the price.
    const sale = { ...SHIRT, price: 899_00, onSale: true }
    expect(priceChangeProblem(sale, 900_00)).toBeNull()
    expect(priceChangeProblem(sale, 899_00)).toContain('on sale at ₹899')
    const planned = { ...SHIRT, next: { price: 849_00, startsAt: new Date(now.getTime() + 5 * DAY) } }
    expect(priceChangeProblem(planned, 850_00)).toBeNull()
    expect(priceChangeProblem(planned, 849_00)).toContain('A sale at ₹849 is set to start')
  })

  it('says the “was” price a sale set to start will show, a raised price never counting before it was offered', () => {
    const at = (days: number) => ({ ...SHIRT, next: { price: 749_00, startsAt: new Date(now.getTime() + days * DAY) } })
    const prior = (product: PricedForChange, price: number) => priceChangeOutcome(product, price, STARTING_CLOTHING_GST, now).priorPrice
    // Five days on, the ₹799 of last month is still within the 30 days.
    expect(prior(at(5), 1_299_00)).toBe(799_00)
    // Fifteen days on, ₹999 is the lowest; the raise to ₹1,299 does not make it "was ₹1,299".
    expect(prior(at(15), 1_299_00)).toBe(999_00)
    // Lowered today, the new price is the lowest.
    expect(prior(at(15), 899_00)).toBe(899_00)
    // Forty days on, only the new price was offered in the 30 days before.
    expect(prior(at(40), 1_299_00)).toBe(1_299_00)
    // On sale meanwhile, customers go on paying the sale price: the regular one never counts.
    const onSale = { ...at(15), price: 899_00, onSale: true, history: [{ price: 899_00, from: new Date(now.getTime() - 60 * DAY), until: null }] }
    expect(prior(onSale, 1_299_00)).toBe(899_00)
    // A draft was not offered, so nothing is claimed.
    expect(prior({ ...at(40), history: [] }, 1_299_00)).toBeNull()
  })

  it('says when the price moves to another rate of GST', () => {
    const gst = (from: number, to: number, over: Partial<PricedForChange> = {}) => priceChangeOutcome({ ...SHIRT, regular: from * 100, price: from * 100, ...over }, to * 100, STARTING_CLOTHING_GST, now).gst
    expect(gst(999, 1_099)).toBeNull()
    expect(gst(2_499, 2_799)).toEqual({ from: 5, to: 18 })
    expect(gst(2_799, 2_599)).toEqual({ from: 18, to: 5 })
    // A pack is taxed by the value of a piece, and other goods at a rate of their own.
    expect(gst(2_499, 2_799, { gstRule: { kind: 'apparel', pieces: 3 } })).toBeNull()
    expect(gst(2_499, 2_799, { gstRule: { kind: 'fixed', ratePercent: 18 } })).toBeNull()
  })

  it('says what customers pay, what becomes of a sale and when GST changes', () => {
    const words = (over: Partial<PricedForChange>, price: number, status: 'active' | 'draft' = 'active', categoryHidden = false) => {
      const product = { ...SHIRT, status, categoryHidden, ...over }
      return newPriceOutcome(product, price, priceChangeOutcome(product, price, STARTING_CLOTHING_GST, now), now)
    }
    expect(words({}, 1_099_00)).toBe('Customers pay ₹1,099.')
    expect(words({}, 1_099_00, 'draft')).toBe('Once it is published, customers pay ₹1,099.')
    expect(words({}, 1_099_00, 'active', true)).toBe('Once its category is shown, customers pay ₹1,099.')
    expect(words({}, 1_099_00, 'draft', true)).toBe('Once it is published, customers pay ₹1,099.')
    expect(words({}, 2_799_00)).toBe('Customers pay ₹2,799. GST changes from 5% to 18%.')
    const sale = { price: 899_00, onSale: true, priorPrice: 999_00 }
    expect(words(sale, 1_099_00)).toBe('Its sale price stays ₹899, was ₹999. The new price applies once the sale ends.')
    expect(words({ ...sale, priorPrice: null }, 2_799_00)).toBe('Its sale price stays ₹899, with no “was” price. The new price applies once the sale ends. GST changes from 5% to 18% once the sale ends.')
    expect(words({ ...sale, endsAt: new Date('2026-12-31T18:30:00Z') }, 1_099_00)).toBe('Its sale price stays ₹899, was ₹999, until 31 December. The new price applies after that.')
    const next = { price: 749_00, startsAt: new Date('2026-12-15T18:30:00Z') }
    expect(words({ next }, 1_099_00)).toBe('Customers pay ₹1,099. From 16 December, on sale at ₹749, was ₹999.')
    expect(words({ next: { ...next, price: 850_00 }, history: [{ price: 799_00, from: new Date(now.getTime() - DAY), until: now }] }, 1_099_00)).toContain('on sale at ₹850, with no “was” price.')
  })

  it('reads the form, with a problem beside its field', () => {
    const read = (over: Partial<typeof NEW_PRICE_CHANGE>) => readPriceChange({ ...NEW_PRICE_CHANGE, ...over })
    expect(read({ percent: '7.5' })).toEqual({ change: { direction: 'raise', by: { kind: 'percent', percent: 7.5 }, ending: 'rupee' }, errors: {} })
    expect(read({ direction: 'lower', kind: 'amount', amount: '1,000', ending: 'nine' })).toEqual({ change: { direction: 'lower', by: { kind: 'amount', amount: 1_000_00 }, ending: 'nine' }, errors: {} })
    expect(read({ percent: '100' }).change).not.toBeNull()
    expect(read({ direction: 'lower', percent: '100' })).toMatchObject({ change: null, errors: { percent: expect.stringContaining('up to 90') } })
    for (const typed of ['', '0', '-5', 'ten', '1.234']) expect(read({ percent: typed }).errors.percent, typed).toBeTruthy()
    for (const typed of ['', '0', '49.50', '-20']) expect(read({ kind: 'amount', amount: typed }).errors.amount, typed).toBeTruthy()
  })
})
