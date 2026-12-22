import { describe, expect, it } from 'vitest'
import { sameLineSet, totalChangedRefusal } from '@/lib/checkout-changes'

describe('what checkout showed against the order', () => {
  it('compares the lines as sizes and quantities, in any order', () => {
    const a = [
      { variantId: 3, quantity: 1 },
      { variantId: 9, quantity: 2 },
    ]
    expect(sameLineSet(a, [...a].reverse())).toBe(true)
    expect(sameLineSet(a, [{ variantId: 3, quantity: 1 }, { variantId: 9, quantity: 1 }])).toBe(false)
    expect(sameLineSet(a, [{ variantId: 3, quantity: 1 }, { variantId: 8, quantity: 2 }])).toBe(false)
    expect(sameLineSet(a, a.slice(0, 1))).toBe(false)
    expect(sameLineSet([], [])).toBe(true)
  })

  it('says the new total with the amount apart, for a .price span', () => {
    const words = totalChangedRefusal(20_000_00)
    expect(words.text).toBe('Your total is now ₹20,000. You have not been charged. Please review your order and place it again.')
    expect(`${words.lead}₹20,000${words.tail}`).toBe(words.text)
    expect(words.total).toBe(20_000_00)
  })
})
