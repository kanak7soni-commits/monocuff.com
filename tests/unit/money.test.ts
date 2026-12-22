import { describe, expect, it } from 'vitest'
import { formatINR, formatINRSpoken, rupees, withoutSeparators } from '@/lib/money'

describe('formatINR', () => {
  it('uses Indian digit grouping with no space after the rupee sign', () => {
    expect(formatINR(rupees(68_500))).toBe('₹68,500')
    expect(formatINR(rupees(1_48_000))).toBe('₹1,48,000')
    expect(formatINR(rupees(12_50_000))).toBe('₹12,50,000')
    expect(formatINR(rupees(950))).toBe('₹950')
  })
  it('shows paise only when present', () => {
    expect(formatINR(12_345_50)).toBe('₹12,345.50')
    expect(formatINR(5)).toBe('₹0.05')
  })
  it('rejects fractional paise', () => {
    expect(() => formatINR(10.5)).toThrow()
  })
  it('has a spoken form', () => {
    expect(formatINRSpoken(rupees(68_500))).toBe('68,500 rupees')
  })
})

describe('withoutSeparators', () => {
  it('takes out the commas between thousands, lakhs and crores', () => {
    for (const [typed, plain] of [['1299', '1299'], ['1,299', '1299'], ['1,04,900', '104900'], ['104,900', '104900'], ['1,00,00,000', '10000000'], ['1,234,567', '1234567'], ['1,299.50', '1299.50'], ['', '']]) {
      expect(withoutSeparators(typed!)).toBe(plain)
    }
  })
  it('refuses a comma anywhere else, such as a decimal one', () => {
    for (const typed of ['1099,00', '1,5', '12,0', '750,50', '10,99', '1,2990', ',500', '1,,299', '1299,', '1.299,00', '1,299.5,0']) expect(withoutSeparators(typed)).toBeNull()
  })
})
