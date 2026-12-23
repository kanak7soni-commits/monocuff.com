import { describe, expect, it } from 'vitest'
import { NEW_SALE, readSale, saleEnd, saleOutcome, salePriceOf, saleProblem, saleSeen, type SaleProduct } from '@/lib/sale'

const DAY = 86_400_000
const now = new Date('2026-12-01T06:00:00Z')
const read = (over: Partial<typeof NEW_SALE>) => readSale({ ...NEW_SALE, ...over }, now)

describe('a sale on several products', () => {
  it('takes a percentage off the regular price to the nearest rupee, or sets one price', () => {
    expect(salePriceOf(999_00, { kind: 'percent', percent: 20 })).toBe(799_00)
    expect(salePriceOf(1_049_00, { kind: 'percent', percent: 15 })).toBe(892_00)
    expect(salePriceOf(999_00, { kind: 'price', price: 749_00 })).toBe(749_00)
  })

  it('says why a product cannot join it', () => {
    const product = { regular: 999_00, onSale: false, endsAt: null }
    expect(saleProblem(product, 799_00, null)).toBeNull()
    expect(saleProblem({ ...product, regular: 0 }, 799_00, null)).toContain('no price')
    expect(saleProblem(product, 999_00, null)).toContain('lower than its price, ₹999')
    expect(saleProblem({ ...product, regular: 2_00 }, 20, null)).toContain('below ₹1')
    // Its current sale keeps its own end, which a sale to come would replace.
    const running = { ...product, onSale: true, endsAt: new Date(now.getTime() + DAY) }
    expect(saleProblem(running, 799_00, new Date(now.getTime() + 2 * DAY))).toContain('End that sale first')
    expect(saleProblem(running, 799_00, null)).toBeNull()
  })

  it('is told apart from another by its price, its dates and the regular price', () => {
    const later = (days: number) => new Date(now.getTime() + days * DAY)
    const shown = { regular: 999_00, price: 799_00, endsAt: later(3), next: null }
    const others = [
      { ...shown, regular: 1_049_00 },
      { ...shown, price: 749_00 },
      { ...shown, endsAt: later(4) },
      { ...shown, endsAt: null },
      ...[later(9), null].map((endsAt) => ({ ...shown, endsAt: null, next: { price: 699_00, startsAt: later(5), endsAt } })),
      { ...shown, endsAt: null, next: { price: 699_00, startsAt: later(6), endsAt: later(9) } },
    ]
    expect(new Set([shown, ...others].map(saleSeen)).size).toBe(8)
    expect(saleSeen({ ...shown, endsAt: later(3) })).toBe(saleSeen(shown))
  })

  it('knows whose end a product keeps: the sale it is in, or the one to come', () => {
    const [starts, ends] = [new Date(now.getTime() + DAY), new Date(now.getTime() + 2 * DAY)]
    expect(saleEnd({ saleStartsAt: null, saleEndsAt: ends })).toBe(ends)
    expect(saleEnd({ saleStartsAt: null, saleEndsAt: null })).toBeNull()
    expect(saleEnd({ saleStartsAt: starts, saleEndsAt: ends })).toBeNull()
  })

  it('judges the “was” price at the moment the sale starts', () => {
    // On sale at ₹799 until 20 days ago, ₹999 since.
    const product: SaleProduct = {
      regular: 999_00,
      price: 999_00,
      onSale: false,
      priorPrice: null,
      endsAt: null,
      history: [
        { price: 799_00, from: new Date(now.getTime() - 40 * DAY), until: new Date(now.getTime() - 20 * DAY) },
        { price: 999_00, from: new Date(now.getTime() - 20 * DAY), until: null },
      ],
    }
    expect(saleOutcome(product, 849_00, null, now)).toEqual({ priorPrice: null, lowest: 799_00 })
    expect(saleOutcome(product, 749_00, null, now)).toEqual({ priorPrice: 799_00, lowest: 799_00 })
    expect(saleOutcome(product, 849_00, new Date(now.getTime() + 11 * DAY), now)).toEqual({ priorPrice: 999_00, lowest: 999_00 })
  })

  it('reads the form in Indian time, a day without a time whole', () => {
    expect(read({ percent: '20' })).toEqual({ ok: true, sale: { offer: { kind: 'percent', percent: 20 }, startsAt: null, endsAt: null } })
    expect(read({ kind: 'price', price: '1,199', startDate: '2026-12-24', startTime: '18:00', endDate: '2026-12-31' })).toEqual({
      ok: true,
      sale: { offer: { kind: 'price', price: 1_199_00 }, startsAt: new Date('2026-12-24T12:30:00Z'), endsAt: new Date('2026-12-31T18:30:00Z') },
    })
  })

  it('names each problem beside its field', () => {
    expect(read({ percent: '95' })).toMatchObject({ ok: false, errors: { percent: expect.any(String) } })
    expect(read({ kind: 'price', price: 'cheap' })).toMatchObject({ ok: false, errors: { price: expect.any(String) } })
    expect(read({ percent: '20', startDate: '2026-11-30' })).toMatchObject({ ok: false, errors: { startDate: expect.stringContaining('has not passed') } })
    expect(read({ percent: '20', endDate: '2026-11-30' })).toMatchObject({ ok: false, errors: { endDate: expect.stringContaining('has not passed') } })
    expect(read({ percent: '20', startDate: '2026-12-10', endDate: '2026-12-08' })).toMatchObject({ ok: false, errors: { endDate: expect.stringContaining('after the start') } })
    expect(read({ percent: '20', startTime: '10:00' })).toMatchObject({ ok: false, errors: { startDate: expect.any(String) } })
  })
})
