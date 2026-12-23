import { describe, expect, it } from 'vitest'
import { rupees } from '@/lib/money'
import { discountPercent, priceParts } from '@/ui/Price/price'

describe('priceParts', () => {
  it('formats an ordinary price with Indian grouping and no sale', () => {
    expect(priceParts(rupees(68_500))).toEqual({
      now: '₹68,500',
      was: null,
      onSale: false,
      percentOff: null,
      spoken: '₹68,500',
    })
    expect(priceParts(rupees(1_48_000)).now).toBe('₹1,48,000')
  })

  it('reads a zero amount as Free, as in a price cell', () => {
    expect(priceParts(0).now).toBe('Free')
    expect(priceParts(0).onSale).toBe(false)
  })

  it('shows a was-price only when it is higher than the amount to pay', () => {
    const sale = priceParts(rupees(47_950), rupees(68_500))
    expect(sale.onSale).toBe(true)
    expect(sale.now).toBe('₹47,950')
    expect(sale.was).toBe('₹68,500')
    expect(sale.percentOff).toBe(30)
    expect(sale.spoken).toBe('Sale price ₹47,950, was ₹68,500')
  })

  it('ignores a missing, equal or lower was-price rather than printing a false sale', () => {
    for (const was of [undefined, null, rupees(68_500), rupees(60_000)]) {
      const parts = priceParts(rupees(68_500), was)
      expect(parts.onSale).toBe(false)
      expect(parts.was).toBeNull()
      expect(parts.percentOff).toBeNull()
    }
  })

  it('treats a free item that used to cost something as a sale', () => {
    const parts = priceParts(0, rupees(2_500))
    expect(parts.now).toBe('Free')
    expect(parts.onSale).toBe(true)
    expect(parts.spoken).toBe('Sale price Free, was ₹2,500')
  })

  it('rejects amounts that are not whole paise', () => {
    expect(() => priceParts(10.5)).toThrow()
    expect(() => priceParts(rupees(100), 99.5)).toThrow()
  })
})

describe('discountPercent', () => {
  it('rounds down so a reduction is never overstated', () => {
    // 68,500 to 47,950 is 30.0 % exactly; 68,500 to 47,999 is 29.9 %.
    expect(discountPercent(rupees(47_950), rupees(68_500))).toBe(30)
    expect(discountPercent(rupees(47_999), rupees(68_500))).toBe(29)
    expect(discountPercent(rupees(1), rupees(3))).toBe(66)
  })

  it('returns null when there is no reduction', () => {
    expect(discountPercent(rupees(68_500), rupees(68_500))).toBeNull()
    expect(discountPercent(rupees(70_000), rupees(68_500))).toBeNull()
    expect(discountPercent(0, 0)).toBeNull()
  })

  it('gives 100 for a free item that had a price', () => {
    expect(discountPercent(0, rupees(2_500))).toBe(100)
  })
})
