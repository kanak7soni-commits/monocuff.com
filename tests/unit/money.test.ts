import { describe, expect, it } from 'vitest'
import { formatINR, formatINRSpoken, rupees } from '@/lib/money'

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
