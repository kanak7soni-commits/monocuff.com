import { describe, expect, it } from 'vitest'
import { rupees } from '@/lib/money'
import { totals } from '@/lib/pricing'
import { STARTING_RULES } from '@/lib/shop-rules'

const apparel = { kind: 'apparel' } as const

describe('totals', () => {
  it('reproduces the desktop bag: ₹88,300 with ₹13,469 GST, UPI allowed, no COD', () => {
    const t = totals([
      { unitPrice: rupees(68_500), quantity: 1, gstRule: apparel },
      { unitPrice: rupees(19_800), quantity: 1, gstRule: apparel },
    ], STARTING_RULES)
    expect(t.total).toBe(rupees(88_300))
    expect(Math.round(t.tax / 100)).toBe(13_469)
    // EMI is not offered (MONOCUFF.md §5): the totals carry no monthly figure for it.
    expect(t).not.toHaveProperty('emiFrom')
    expect(t.upiAvailable).toBe(true)
    expect(t.codAvailable).toBe(false)
    expect(t.itemCount).toBe(2)
  })
  it('reproduces the phone bag: ₹74,000 with ₹11,288 GST', () => {
    const t = totals([
      { unitPrice: rupees(59_500), quantity: 1, gstRule: apparel },
      { unitPrice: rupees(14_500), quantity: 1, gstRule: apparel },
    ], STARTING_RULES)
    expect(t.total).toBe(rupees(74_000))
    expect(Math.round(t.tax / 100)).toBe(11_288)
  })
  it('turns UPI off above ₹1,00,000 and adds express delivery to the total', () => {
    const t = totals([{ unitPrice: rupees(68_500), quantity: 2, gstRule: apparel }], STARTING_RULES, { deliveryFee: rupees(750) })
    expect(t.total).toBe(rupees(1_37_750))
    expect(t.upiAvailable).toBe(false)
  })
  it('splits tax by place of supply', () => {
    const intra = totals([{ unitPrice: rupees(42_500), quantity: 1, gstRule: apparel }], STARTING_RULES, { placeOfSupplyStateCode: '27' })
    expect(intra.split!.igst).toBe(0)
    const inter = totals([{ unitPrice: rupees(42_500), quantity: 1, gstRule: apparel }], STARTING_RULES, { placeOfSupplyStateCode: '07' })
    expect(inter.split!.igst).toBe(inter.tax)
  })
})
