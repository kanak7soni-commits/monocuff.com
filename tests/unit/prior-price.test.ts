import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { priceInShop, priceOutcome } from '@/app/(admin)/admin/(office)/products/price-words'
import { priceInHistory } from '@/lib/product-history'
import {
  lowestPriceBefore,
  offeredBefore,
  PRIOR_PRICE_DAYS,
  priorPriceWindowStart,
  reductionAfterChange,
  reductionFrom,
  reductionOnPublish,
  wasPriceIfSaved,
  type OfferedPrice,
  type Reduction,
} from '@/lib/prior-price'
import { discountPercent } from '@/ui/Price'

/*
 * The prior price of a price reduction (E-Commerce Rules 2020, rule 4(13) as amended in 2026): the
 * lowest price offered in the 30 days before the reduction began, its boundaries, and when a
 * reduction may be announced at all.
 */

const DAY = 86_400_000
/** The moment a cut is made in most cases below: Thursday 1 October 2026, 10 am IST. */
const CUT = new Date('2026-10-01T10:00:00+05:30')
/** `days` days before (negative) or after the cut. */
const day = (days: number) => new Date(CUT.getTime() + days * DAY)
const period = (price: number, from: Date, until: Date | null): OfferedPrice => ({ price, from, until })

/** The Chambray Shirt's starting history: ₹1,049 since May, cut to ₹899 on 1 October. */
const chambray = [period(1_049_00, new Date('2026-05-01T10:00:00+05:30'), CUT)]

describe('the prior price', () => {
  it('looks back 30 days', () => {
    expect(PRIOR_PRICE_DAYS).toBe(30)
    expect(priorPriceWindowStart(CUT)).toEqual(day(-30))
  })

  it('is the price offered before the cut when it was the only one', () => {
    expect(lowestPriceBefore(chambray, CUT)).toBe(1_049_00)
    expect(reductionFrom(chambray, CUT, 899_00, true)).toEqual({ priorPrice: 1_049_00, since: CUT })
  })

  it('is the lowest of the 30 days, not the regular price: a sale that ended last week counts', () => {
    // On sale at ₹899 until a week ago, back at ₹1,049, now cut to ₹849: "was ₹899", not ₹1,049.
    const history = [
      period(1_049_00, day(-120), day(-20)),
      period(899_00, day(-20), day(-7)),
      period(1_049_00, day(-7), CUT),
    ]
    expect(lowestPriceBefore(history, CUT)).toBe(899_00)
    expect(reductionFrom(history, CUT, 849_00, true)).toEqual({ priorPrice: 899_00, since: CUT })
  })

  it('counts a price raised and then cut within the window at its lowest, not at the raised price', () => {
    const history = [period(999_00, day(-90), day(-10)), period(1_199_00, day(-10), CUT)]
    expect(lowestPriceBefore(history, CUT)).toBe(999_00)
    expect(reductionFrom(history, CUT, 949_00, true)).toEqual({ priorPrice: 999_00, since: CUT })
    // Cut back to ₹999 after the raise: not below the lowest of the 30 days, so not a reduction.
    expect(reductionFrom(history, CUT, 999_00, true)).toBeNull()
  })

  it('leaves out a price that ended exactly 30 days before, and keeps one that began exactly then', () => {
    const ended = [period(799_00, day(-60), day(-30)), period(1_049_00, day(-30), CUT)]
    expect(lowestPriceBefore(ended, CUT)).toBe(1_049_00)
    // A millisecond later the ₹799 was still on offer inside the window.
    const stillOn = [period(799_00, day(-60), new Date(day(-30).getTime() + 1)), period(1_049_00, new Date(day(-30).getTime() + 1), CUT)]
    expect(lowestPriceBefore(stillOn, CUT)).toBe(799_00)
    const began = [period(1_049_00, day(-30), CUT)]
    expect(offeredBefore(began, CUT)).toEqual(began)
  })

  it('does not count the price that begins at the cut itself, or one begun after it', () => {
    const history = [period(1_049_00, day(-40), CUT), period(899_00, CUT, null), period(499_00, day(2), day(3))]
    expect(lowestPriceBefore(history, CUT)).toBe(1_049_00)
  })

  it('reads a product listed less than 30 days ago since it was first offered', () => {
    const history = [period(1_099_00, day(-12), CUT)]
    expect(lowestPriceBefore(history, CUT)).toBe(1_099_00)
    expect(reductionFrom(history, CUT, 999_00, true)).toEqual({ priorPrice: 1_099_00, since: CUT })
  })

  it('is none with no history, or when the shirt was out of the shop for all 30 days', () => {
    expect(lowestPriceBefore([], CUT)).toBeNull()
    expect(reductionFrom([], CUT, 899_00, true)).toBeNull()
    // Archived from day -45 to the cut: nothing was on offer in the window.
    const away = [period(1_049_00, day(-200), day(-45))]
    expect(lowestPriceBefore(away, CUT)).toBeNull()
    expect(reductionFrom(away, CUT, 899_00, true)).toBeNull()
  })

  it('ignores a period with no length (two changes at the same moment)', () => {
    const history = [period(1_049_00, day(-50), day(-5)), period(599_00, day(-5), day(-5)), period(1_049_00, day(-5), CUT)]
    expect(lowestPriceBefore(history, CUT)).toBe(1_049_00)
  })

  it('announces no reduction at an equal price, above the prior price, or without a sale price', () => {
    expect(reductionFrom(chambray, CUT, 1_049_00, true)).toBeNull()
    expect(reductionFrom(chambray, CUT, 1_099_00, true)).toBeNull()
    // A price lowered with no sale price set is the shirt's new price, not a reduction to announce.
    expect(reductionFrom(chambray, CUT, 899_00, false)).toBeNull()
  })

  it('works the percentage off from the prior price', () => {
    const reduction = reductionFrom(chambray, CUT, 899_00, true)!
    expect(discountPercent(899_00, reduction.priorPrice)).toBe(14)
  })
})

describe('a reduction over time', () => {
  const announced: Reduction = { priorPrice: 1_049_00, since: CUT }
  const onSale = { price: 899_00, onSale: true, reduction: announced }
  const history = [...chambray, period(899_00, CUT, null)]

  it('keeps its prior price as the days pass: it is stored, not worked out again', () => {
    // Ninety days into the sale the 30 days before now hold only ₹899, but the cut was made on 1 October.
    expect(lowestPriceBefore(history, day(90))).toBe(899_00)
    expect(onSale.reduction).toEqual(announced)
  })

  it('treats a second cut during a sale as a new reduction, against the lowest price before it', () => {
    const second = reductionAfterChange(onSale, { price: 849_00, onSale: true }, history, day(10), true)
    expect(second).toEqual({ priorPrice: 899_00, since: day(10) })
  })

  it('treats a second cut 30 days or more into the sale the same way: the first sale price is the prior price', () => {
    expect(reductionAfterChange(onSale, { price: 849_00, onSale: true }, history, day(45), true)).toEqual({ priorPrice: 899_00, since: day(45) })
  })

  it('shows no "was" price for a sale price raised while the lower one is within the 30 days', () => {
    expect(reductionAfterChange(onSale, { price: 949_00, onSale: true }, history, day(10), true)).toBeNull()
  })

  it('keeps the reduction when only the regular price changes, and ends it with the sale price', () => {
    expect(reductionAfterChange(onSale, { price: 899_00, onSale: true }, history, day(10), true)).toBe(announced)
    expect(reductionAfterChange(onSale, { price: 1_049_00, onSale: false }, history, day(10), true)).toBeNull()
    // The sale price made the regular price: the same price to pay, no reduction.
    expect(reductionAfterChange(onSale, { price: 899_00, onSale: false }, history, day(10), true)).toBeNull()
  })

  it('cannot call the price already on offer a sale by raising the regular price above it', () => {
    const plain = { price: 899_00, onSale: false, reduction: null }
    const offered = [period(899_00, day(-60), null)]
    expect(reductionAfterChange(plain, { price: 899_00, onSale: true }, offered, CUT, true)).toBeNull()
  })

  it('judges a cut made while the shirt is out of the shop when it goes back in', () => {
    const plain = { price: 1_049_00, onSale: false, reduction: null }
    const away = [period(1_049_00, day(-100), day(-5))]
    const cut = reductionAfterChange(plain, { price: 899_00, onSale: true }, away, day(-3), false)
    expect(cut).toBeNull()
    // Published again at the cut: ₹1,049 was on offer five days before.
    expect(reductionOnPublish({ price: 899_00, onSale: true, reduction: cut }, away, CUT)).toEqual({ priorPrice: 1_049_00, since: CUT })
    // Published again after 30 days and more away: nothing to compare with.
    expect(reductionOnPublish({ price: 899_00, onSale: true, reduction: cut }, away, day(30))).toBeNull()
  })

  it('carries a reduction on when the shirt comes back at the price it left at', () => {
    const left = [...chambray, period(899_00, CUT, day(5))]
    expect(reductionOnPublish(onSale, left, day(8))).toBe(announced)
    // At another price it is judged again.
    expect(reductionOnPublish({ ...onSale, price: 849_00 }, left, day(8))).toEqual({ priorPrice: 899_00, since: day(8) })
    // Away for 30 days or more, it is a new announcement with nothing before it: no "was" price.
    expect(reductionOnPublish(onSale, left, day(34))).toBe(announced)
    expect(reductionOnPublish(onSale, left, day(35))).toBeNull()
    // The price of a shirt still in the shop at the same moment carries on too (no gap at all).
    expect(reductionOnPublish(onSale, history, day(60))).toBe(announced)
  })

  it('never makes a new shirt’s first price a reduction', () => {
    expect(reductionOnPublish({ price: 899_00, onSale: true, reduction: null }, [], CUT)).toBeNull()
    expect(reductionOnPublish({ price: 899_00, onSale: false, reduction: null }, chambray, CUT)).toBeNull()
  })
})

describe('what the office says before a price is saved', () => {
  const plain = { price: 1_049_00, onSale: false, priorPrice: null }
  const reduced = { price: 899_00, onSale: true, priorPrice: 1_049_00 }

  it('works out the "was" price as saving would', () => {
    expect(wasPriceIfSaved(plain, { price: 899_00, onSale: true }, 1_049_00)).toBe(1_049_00)
    expect(wasPriceIfSaved(plain, { price: 899_00, onSale: true }, 849_00)).toBeNull()
    expect(wasPriceIfSaved(plain, { price: 899_00, onSale: true }, 899_00)).toBeNull()
    expect(wasPriceIfSaved(plain, { price: 899_00, onSale: true }, null)).toBeNull()
    expect(wasPriceIfSaved(plain, { price: 899_00, onSale: false }, 1_049_00)).toBeNull()
    // The price customers pay stays the same: what they see stays the same.
    expect(wasPriceIfSaved(reduced, { price: 899_00, onSale: true }, 899_00)).toBe(1_049_00)
    expect(wasPriceIfSaved(reduced, { price: 849_00, onSale: true }, 899_00)).toBe(899_00)
    expect(wasPriceIfSaved(reduced, { price: 949_00, onSale: true }, 899_00)).toBeNull()
  })

  it('says what customers see, and why there is no "was" price', () => {
    const shirt = { name: 'The Chambray Shirt', price: 1_049_00, state: 'shop' as const, lowest: 1_049_00 }
    expect(priceOutcome({ ...shirt, salePrice: null, priorPrice: null })).toBe('Customers pay ₹1,049.')
    expect(priceOutcome({ ...shirt, salePrice: 899_00, priorPrice: 1_049_00 })).toBe('Customers pay ₹899, was ₹1,049 (14% off). The Chambray Shirt appears in Sale.')
    expect(priceOutcome({ ...shirt, salePrice: 899_00, priorPrice: null, lowest: 849_00 })).toBe('Customers pay ₹899. No “was” price is shown and the product does not appear in Sale, because its lowest price in the last 30 days was ₹849.')
    expect(priceOutcome({ ...shirt, salePrice: 899_00, priorPrice: null, lowest: null })).toBe('Customers pay ₹899. No “was” price is shown and the product does not appear in Sale, because it was not published in the last 30 days.')
    expect(priceOutcome({ ...shirt, salePrice: 899_00, priorPrice: null, lowest: 899_00, saved: true })).toBe('Customers pay ₹899. No “was” price is shown and the product does not appear in Sale.')
    expect(priceOutcome({ ...shirt, state: 'draft', salePrice: 899_00, priorPrice: 1_049_00 })).toBe('Once it is published, customers pay ₹899, was ₹1,049 (14% off). The Chambray Shirt will appear in Sale.')
    expect(priceOutcome({ ...shirt, state: 'new', salePrice: 899_00, priorPrice: null, lowest: null })).toBe('Once it is published, customers pay ₹899. No “was” price will be shown and the product will not appear in Sale, because a new product has no earlier price.')
  })

  it('words a price in the publish dialog and in the history, older entries included', () => {
    expect(priceInShop({ price: 1_049_00, salePrice: 899_00, priorPrice: 1_049_00 })).toBe('₹899, was ₹1,049')
    expect(priceInShop({ price: 1_049_00, salePrice: 899_00, priorPrice: null })).toBe('₹899')
    expect(priceInShop({ price: 1_049_00, salePrice: null, priorPrice: null })).toBe('₹1,049')
    expect(priceInHistory({ price: 1_049_00, salePrice: 899_00, priorPrice: 1_049_00 })).toBe('₹899, was ₹1,049')
    expect(priceInHistory({ price: 1_049_00, salePrice: 899_00 })).toBe('₹899 (sale price, MRP ₹1,049)')
    expect(priceInHistory({ price: 1_049_00, salePrice: null })).toBe('₹1,049')
  })
})

describe('the record of prices', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
  const source = files('src').map((path) => ({ path, text: readFileSync(path, 'utf8') }))

  it('is written with every change of a price or a place in the shop: only src/server/price-history.ts stores them', () => {
    const writes = source.flatMap(({ path, text }) => [...text.matchAll(/update\(products\)\s*\.set\(([\s\S]*?)\)\s*\.where/g)].map((m) => ({ path, set: m[1]! })))
    expect(writes.length).toBeGreaterThan(5)
    const priced = writes.filter((w) => /\b(price|status|compareAtPrice|priorPrice|reducedSince|storedPrices)\b/.test(w.set))
    expect(new Set(priced.map((w) => w.path))).toEqual(new Set(['src/server/price-history.ts']))
    expect(source.filter(({ text }) => /update\s+products\s+set\s+(price|status|compare_at_price|prior_price)/i.test(text)).map((f) => f.path)).toEqual([])
  })

  it('is what every "was" price comes from: the regular price is never passed as one', () => {
    const wrong = source.filter(({ text }) => /was=\{[^}]*(compareAtPrice|salePrice|\.mrp|product\.price)\b[^}]*\}/.test(text)).map((f) => f.path)
    expect(wrong).toEqual([])
  })
})
